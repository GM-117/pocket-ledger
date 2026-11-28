import { versionKey, type AuthUser, type CloudSnapshot, type SyncChange, type SyncOperation, type SyncResult } from '@pocket-ledger/shared';
import { api, ApiError } from '../api/client.js';
import { dataOf, localDb, type LocalSnapshot, type OutboxItem } from '../db/database.js';
import { applyRemoteChanges, clearLocalUser, commitLocal, emptySnapshot, getLocalSnapshot, putLocalSnapshot, replaceWithRemoteSnapshot } from '../db/repository.js';
import { loadPreferences, onLocalCommit, onPersistenceError, setHydrated, setRuntimeUser, waitForPersistence } from '../db/runtime.js';
import { migrateLegacyState, useStore } from '../store.js';
import type { ThemeId } from '../theme.js';
import { diffCloudData } from './diff.js';
import { useSyncStatus } from './status.js';

let syncing = false;
let syncAgain = false;
let rememberedUser: AuthUser | null = null;
let pendingRemote: CloudSnapshot | null = null;

function paint(snapshot: LocalSnapshot) {
  const preferences = loadPreferences();
  useStore.setState({
    ...snapshot.data,
    activeBookId: preferences.activeBookId && snapshot.data.books.some((b) => b.id === preferences.activeBookId)
      ? preferences.activeBookId : snapshot.data.books[0]?.id ?? '',
    hideAmounts: preferences.hideAmounts ?? false,
    theme: (preferences.theme as ThemeId | undefined) ?? 'light',
    guideSeen: preferences.guideSeen ?? false,
  });
}

async function refreshCounts(userId: string) {
  const [pending, conflicts, snapshot] = await Promise.all([
    localDb.outbox.where('userId').equals(userId).count(), localDb.conflicts.where('userId').equals(userId).count(),
    localDb.meta.get(`lastSynced:${userId}`),
  ]);
  useSyncStatus.getState().set({ pending, conflicts, lastSyncedAt: snapshot?.value as string ?? null });
}

function readLegacy(): { data: LocalSnapshot['data']; preferences: ReturnType<typeof loadPreferences> } | null {
  try {
    const raw = localStorage.getItem('pocket-ledger');
    if (!raw) return null;
    const migrated = migrateLegacyState(JSON.parse(raw));
    if (!migrated.books || !migrated.accounts || !migrated.categories || !migrated.txns) return null;
    return {
      data: {
        books: migrated.books, accounts: migrated.accounts, categories: migrated.categories, txns: migrated.txns,
        templates: migrated.templates ?? [], recurrences: migrated.recurrences ?? [], budgets: migrated.budgets ?? {},
      },
      preferences: { activeBookId: migrated.activeBookId, hideAmounts: migrated.hideAmounts, theme: migrated.theme, guideSeen: migrated.guideSeen },
    };
  } catch { return null; }
}

async function initializeDevice() {
  let snapshot = await getLocalSnapshot('device');
  const legacy = readLegacy();
  if (!snapshot) {
    const current = useStore.getState();
    snapshot = { userId: 'device', data: legacy?.data ?? dataOf(current), versions: {}, cursor: 0, updatedAt: new Date().toISOString() };
    await putLocalSnapshot(snapshot);
    if (legacy) localStorage.setItem('pl.device.preferences', JSON.stringify(legacy.preferences));
  }
  setRuntimeUser('device');
  paint(snapshot);
  setHydrated(true);
  return { snapshot, hadLegacy: Boolean(legacy) };
}

async function pullAll(userId: string, syncedEntities = new Set<string>()) {
  let snapshot = await getLocalSnapshot(userId);
  if (!snapshot) return;
  let hasMore = true;
  while (hasMore) {
    const page = await api<{ changes: SyncChange[]; nextCursor: number; hasMore: boolean }>(`/sync/pull?cursor=${snapshot.cursor}&limit=200`);
    await applyRemoteChanges(userId, page.changes, page.nextCursor, syncedEntities);
    hasMore = page.hasMore;
    snapshot = await getLocalSnapshot(userId);
    if (!snapshot) return;
    if (!page.changes.length) break;
  }
}

const cloudIsEmpty = (snapshot: CloudSnapshot) => snapshot.data.books.length === 0 && snapshot.data.accounts.length === 0
  && snapshot.data.categories.length === 0 && snapshot.data.txns.length === 0;

export async function activateUser(user: AuthUser) {
  setHydrated(false);
  useSyncStatus.getState().set({ user, status: 'loading', message: '' });
  setRuntimeUser(user.id);
  rememberedUser = user;
  await localDb.meta.put({ key: 'rememberedUser', value: user });
  let snapshot = await getLocalSnapshot(user.id);
  if (!snapshot) {
    const device = await getLocalSnapshot('device') ?? emptySnapshot('device');
    const remote = await api<CloudSnapshot>('/sync/bootstrap');
    if (cloudIsEmpty(remote)) {
      snapshot = { ...device, userId: user.id };
      await putLocalSnapshot(snapshot);
      const operations = diffCloudData(emptySnapshot(user.id).data, snapshot.data, {});
      await commitLocal(user.id, snapshot, operations);
    } else if (localStorage.getItem('pocket-ledger')) {
      pendingRemote = remote;
      setRuntimeUser(user.id);
      setHydrated(true);
      useSyncStatus.getState().set({ status: 'migration_required', message: '云端和此浏览器都有数据，请选择保留方式' });
      return;
    } else {
      snapshot = { ...remote, userId: user.id, updatedAt: new Date().toISOString() };
      await putLocalSnapshot(snapshot);
    }
  }
  paint(snapshot);
  setHydrated(true);
  await refreshCounts(user.id);
  await synchronize();
}

export async function initializeSync() {
  onPersistenceError((message) => useSyncStatus.getState().set({ status: 'error', message: `本地保存失败：${message}` }));
  onLocalCommit(() => { void synchronize(); });
  await initializeDevice();
  try {
    const session = await api<{ user: AuthUser | null }>('/auth/session');
    if (session.user) await activateUser(session.user);
    else useSyncStatus.getState().set({ status: 'signed_out' });
  } catch {
    const remembered = await localDb.meta.get('rememberedUser');
    rememberedUser = remembered?.value as AuthUser ?? null;
    if (rememberedUser) {
      const snapshot = await getLocalSnapshot(rememberedUser.id);
      if (snapshot) {
        setHydrated(false); setRuntimeUser(rememberedUser.id); paint(snapshot); setHydrated(true);
        await refreshCounts(rememberedUser.id);
        useSyncStatus.getState().set({ status: 'offline', user: rememberedUser });
        return;
      }
    }
    useSyncStatus.getState().set({ status: 'offline', message: '无法连接服务器，首次使用需要联网登录' });
  }
}

export async function login(username: string, password: string) {
  const result = await api<{ user: AuthUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  await activateUser(result.user);
}

export async function synchronize() {
  const user = useSyncStatus.getState().user ?? rememberedUser;
  if (!user || useSyncStatus.getState().status === 'migration_required') return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  useSyncStatus.getState().set({ status: 'syncing', message: '' });
  const inFlight: OutboxItem[] = [];
  const syncedEntities = new Set<string>();
  let operationError = '';
  try {
    await waitForPersistence();
    await pullAll(user.id);
    const conflicts = await localDb.conflicts.where('userId').equals(user.id).toArray();
    const conflictIds = new Set(conflicts.map((c) => c.operationId));
    const pending = (await localDb.outbox.where('userId').equals(user.id).toArray())
      .filter((o) => !conflictIds.has(o.operationId)).sort((a, b) => a.order! - b.order!).slice(0, 100);
    for (const item of pending) {
      await localDb.outbox.update(item.order!, { inFlight: true });
      inFlight.push(item);
    }
    if (pending.length) {
      const operations: SyncOperation[] = pending.map(({ operationId, kind, action, entityId, baseVersion, payload }) => ({ operationId, kind, action, entityId, baseVersion, payload }));
      const response = await api<{ results: SyncResult[] }>('/sync/push', { method: 'POST', body: JSON.stringify({ operations }) });
      for (const result of response.results) {
        const item = pending.find((o) => o.operationId === result.operationId)!;
        if (result.status === 'applied' || result.status === 'duplicate') {
          await localDb.outbox.delete(item.order!);
          syncedEntities.add(versionKey(item.kind, item.entityId));
        } else if (result.status === 'conflict' && result.current) {
          await localDb.conflicts.put({ operationId: item.operationId, userId: user.id, local: item, remote: result.current, message: result.message });
          await localDb.outbox.update(item.order!, { inFlight: false });
        } else {
          operationError = result.message ?? '部分操作未能同步，请检查后重试';
          await localDb.outbox.update(item.order!, { inFlight: false, attempts: item.attempts + 1 });
        }
      }
    }
    await pullAll(user.id, syncedEntities);
    const snapshot = await getLocalSnapshot(user.id);
    if (snapshot) paint(snapshot);
    const conflictCount = await localDb.conflicts.where('userId').equals(user.id).count();
    const timestamp = new Date().toISOString();
    await localDb.meta.put({ key: `lastSynced:${user.id}`, value: timestamp });
    await refreshCounts(user.id);
    const pendingCount = await localDb.outbox.where('userId').equals(user.id).count();
    if (pendingCount > conflictCount && !operationError) syncAgain = true;
    useSyncStatus.getState().set({
      status: conflictCount ? 'conflict' : operationError ? 'error' : 'idle',
      message: conflictCount ? '请处理同步冲突' : operationError,
    });
  } catch (error) {
    for (const item of inFlight) await localDb.outbox.update(item.order!, { inFlight: false }).catch(() => undefined);
    const offline = !navigator.onLine || error instanceof TypeError;
    useSyncStatus.getState().set({ status: offline ? 'offline' : 'error', message: error instanceof Error ? error.message : '同步失败' });
    if (error instanceof ApiError && error.status === 401) useSyncStatus.getState().set({ status: 'signed_out', user: null });
  } finally {
    syncing = false;
    await refreshCounts(user.id);
    if (syncAgain) {
      syncAgain = false;
      queueMicrotask(() => void synchronize());
    }
  }
}

export async function resolveConflict(operationId: string, choice: 'local' | 'remote') {
  const conflict = await localDb.conflicts.get(operationId);
  if (!conflict) return;
  if (choice === 'local') {
    const item = await localDb.outbox.where('operationId').equals(operationId).first();
    if (item) await localDb.outbox.update(item.order!, { baseVersion: conflict.remote.version, inFlight: false });
  } else {
    const item = await localDb.outbox.where('operationId').equals(operationId).first();
    if (item) await localDb.outbox.delete(item.order!);
    const change: SyncChange = { seq: 0, kind: conflict.local.kind, action: conflict.remote.payload === null ? 'delete' : 'upsert',
      entityId: conflict.local.entityId, version: conflict.remote.version, payload: conflict.remote.payload };
    await applyRemoteChanges(conflict.userId, [change], (await getLocalSnapshot(conflict.userId))?.cursor ?? 0, new Set());
  }
  await localDb.conflicts.delete(operationId);
  const snapshot = await getLocalSnapshot(conflict.userId);
  if (snapshot) paint(snapshot);
  await synchronize();
}

export async function logout() {
  const user = useSyncStatus.getState().user;
  if (!user) return;
  const pending = await localDb.outbox.where('userId').equals(user.id).count();
  if (pending) throw new Error('仍有未同步操作，请先联网同步');
  await api('/auth/logout', { method: 'POST', body: '{}' });
  setHydrated(false);
  await clearLocalUser(user.id);
  await clearLocalUser('device');
  await localDb.meta.delete('rememberedUser');
  localStorage.removeItem('pocket-ledger');
  useSyncStatus.getState().set({ user: null, status: 'signed_out', pending: 0, conflicts: 0 });
  window.location.reload();
}

export function startSyncScheduler() {
  window.addEventListener('online', () => void synchronize());
  window.addEventListener('focus', () => void synchronize());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void synchronize(); });
}

export async function chooseLocalForMigration() {
  const user = useSyncStatus.getState().user;
  if (!user || !pendingRemote) return;
  const device = await getLocalSnapshot('device');
  if (!device) throw new Error('找不到此浏览器的本地数据');
  const base = { ...pendingRemote, userId: user.id, updatedAt: new Date().toISOString() };
  await replaceWithRemoteSnapshot(base);
  const operations = diffCloudData(base.data, device.data, base.versions);
  await commitLocal(user.id, { ...base, data: device.data }, operations);
  pendingRemote = null;
  const snapshot = await getLocalSnapshot(user.id);
  if (snapshot) paint(snapshot);
  useSyncStatus.getState().set({ status: 'idle' });
  await synchronize();
}

export async function chooseCloudForMigration() {
  const user = useSyncStatus.getState().user;
  if (!user || !pendingRemote) return;
  const snapshot = { ...pendingRemote, userId: user.id, updatedAt: new Date().toISOString() };
  await replaceWithRemoteSnapshot(snapshot);
  pendingRemote = null;
  paint(snapshot);
  useSyncStatus.getState().set({ status: 'idle' });
  await refreshCounts(user.id);
}
