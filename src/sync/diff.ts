import { versionKey, type CloudData, type EntityKind, type SyncOperation } from '@pocket-ledger/shared';

function operationId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const collections = {
  book: 'books', account: 'accounts', category: 'categories', txn: 'txns',
  template: 'templates', recurrence: 'recurrences',
} as const;

export function diffCloudData(previous: CloudData, next: CloudData, versions: Record<string, number>): SyncOperation[] {
  const operations: SyncOperation[] = [];
  for (const [kind, key] of Object.entries(collections) as [Exclude<EntityKind, 'budget'>, typeof collections[keyof typeof collections]][]) {
    const before = new Map(previous[key].map((item) => [item.id, item]));
    const after = new Map(next[key].map((item) => [item.id, item]));
    for (const [id, payload] of after) {
      if (JSON.stringify(before.get(id)) !== JSON.stringify(payload)) {
        operations.push({ operationId: operationId(), kind, action: 'upsert', entityId: id,
          baseVersion: versions[versionKey(kind, id)] ?? 0, payload });
      }
    }
    for (const id of before.keys()) {
      if (!after.has(id)) operations.push({ operationId: operationId(), kind, action: 'delete', entityId: id,
        baseVersion: versions[versionKey(kind, id)] ?? 0 });
    }
  }
  const bookIds = new Set([...Object.keys(previous.budgets), ...Object.keys(next.budgets)]);
  for (const bookId of bookIds) {
    if (previous.budgets[bookId] === next.budgets[bookId]) continue;
    const amount = next.budgets[bookId];
    operations.push(amount === undefined ? {
      operationId: operationId(), kind: 'budget', action: 'delete', entityId: bookId,
      baseVersion: versions[versionKey('budget', bookId)] ?? 0,
    } : {
      operationId: operationId(), kind: 'budget', action: 'upsert', entityId: bookId,
      baseVersion: versions[versionKey('budget', bookId)] ?? 0, payload: { bookId, amount },
    });
  }
  return operations;
}
