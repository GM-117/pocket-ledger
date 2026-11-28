import { EMPTY_CLOUD_DATA, versionKey, type SyncChange, type SyncOperation } from '@pocket-ledger/shared';
import { localDb, type LocalSnapshot, type OutboxItem } from './database.js';

const now = () => new Date().toISOString();

export async function getLocalSnapshot(userId: string) {
  return localDb.snapshots.get(userId);
}

export async function putLocalSnapshot(snapshot: LocalSnapshot) {
  await localDb.snapshots.put(snapshot);
}

export async function commitLocal(userId: string, snapshot: LocalSnapshot, operations: SyncOperation[]) {
  await localDb.transaction('rw', [localDb.snapshots, localDb.outbox], async () => {
    const current = await localDb.snapshots.get(userId);
    await localDb.snapshots.put({ ...snapshot, versions: current?.versions ?? snapshot.versions, cursor: current?.cursor ?? snapshot.cursor, updatedAt: now() });
    for (const operation of operations) {
      const pending = await localDb.outbox.where('[userId+kind+entityId]').equals([userId, operation.kind, operation.entityId]).toArray();
      const existing = pending.find((o) => !o.inFlight);
      if (!existing) {
        await localDb.outbox.add({ ...operation, userId, inFlight: false, attempts: 0 });
        continue;
      }
      if (existing.action === 'upsert' && operation.action === 'upsert') {
        await localDb.outbox.update(existing.order!, { payload: operation.payload });
      } else if (existing.action === 'upsert' && operation.action === 'delete') {
        if (existing.baseVersion === 0) await localDb.outbox.delete(existing.order!);
        else await localDb.outbox.update(existing.order!, { action: 'delete', payload: undefined });
      } else if (existing.action === 'delete' && operation.action === 'upsert') {
        await localDb.outbox.update(existing.order!, { action: 'upsert', payload: operation.payload });
      }
    }
  });
}

function applyToData(snapshot: LocalSnapshot, change: SyncChange) {
  const data = structuredClone(snapshot.data);
  const collection = { book: 'books', account: 'accounts', category: 'categories', txn: 'txns', template: 'templates', recurrence: 'recurrences' } as const;
  if (change.kind === 'budget') {
    if (change.action === 'delete') delete data.budgets[change.entityId];
    else data.budgets[change.entityId] = (change.payload as { amount: number }).amount;
  } else {
    const key = collection[change.kind];
    const list = data[key] as { id: string }[];
    const index = list.findIndex((item) => item.id === change.entityId);
    if (change.action === 'delete') { if (index >= 0) list.splice(index, 1); }
    else if (index >= 0) list[index] = change.payload as { id: string };
    else list.push(change.payload as { id: string });
  }
  return data;
}

export async function applyRemoteChanges(userId: string, changes: SyncChange[], nextCursor: number, syncedEntities: Set<string>) {
  return localDb.transaction('rw', [localDb.snapshots, localDb.outbox, localDb.conflicts], async () => {
    const snapshot = await localDb.snapshots.get(userId);
    if (!snapshot) return;
    let current = structuredClone(snapshot);
    for (const change of changes) {
      const key = versionKey(change.kind, change.entityId);
      const pending = (await localDb.outbox.where('userId').equals(userId).toArray()).filter((o) => o.kind === change.kind && o.entityId === change.entityId);
      if (pending.length) {
        if (syncedEntities.has(key)) {
          for (const item of pending.filter((o) => !o.inFlight)) await localDb.outbox.update(item.order!, { baseVersion: change.version });
          current.versions[key] = change.version;
        } else if (change.version > Math.max(...pending.map((o) => o.baseVersion))) {
          for (const item of pending) {
            await localDb.conflicts.put({ operationId: item.operationId, userId, local: item,
              remote: { version: change.version, payload: change.payload }, message: '云端存在更新版本' });
            await localDb.outbox.update(item.order!, { inFlight: false });
          }
        }
      } else {
        current = { ...current, data: applyToData(current, change), versions: { ...current.versions, [key]: change.version } };
      }
      current.cursor = Math.max(current.cursor, change.seq);
    }
    current.cursor = Math.max(current.cursor, nextCursor);
    current.updatedAt = now();
    await localDb.snapshots.put(current);
  });
}

export async function replaceWithRemoteSnapshot(snapshot: LocalSnapshot) {
  await localDb.transaction('rw', [localDb.snapshots, localDb.outbox, localDb.conflicts], async () => {
    const pending = await localDb.outbox.where('userId').equals(snapshot.userId).count();
    if (pending) throw new Error('存在未同步操作，不能使用云端数据覆盖');
    await localDb.snapshots.put({ ...snapshot, updatedAt: now() });
    await localDb.conflicts.where('userId').equals(snapshot.userId).delete();
  });
}

export async function clearLocalUser(userId: string) {
  await localDb.transaction('rw', [localDb.snapshots, localDb.outbox, localDb.conflicts], async () => {
    await localDb.snapshots.delete(userId);
    await localDb.outbox.where('userId').equals(userId).delete();
    await localDb.conflicts.where('userId').equals(userId).delete();
  });
}

export function emptySnapshot(userId: string): LocalSnapshot {
  return { userId, data: structuredClone(EMPTY_CLOUD_DATA), versions: {}, cursor: 0, updatedAt: now() };
}

export type { OutboxItem };
