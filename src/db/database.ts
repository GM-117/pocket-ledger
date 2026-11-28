import Dexie, { type Table } from 'dexie';
import type { CloudData, SyncOperation, SyncResult } from '@pocket-ledger/shared';

export interface LocalSnapshot {
  userId: string;
  data: CloudData;
  versions: Record<string, number>;
  cursor: number;
  updatedAt: string;
}

export interface OutboxItem extends SyncOperation {
  order?: number;
  userId: string;
  inFlight: boolean;
  attempts: number;
}

export interface ConflictItem {
  operationId: string;
  userId: string;
  local: SyncOperation;
  remote: NonNullable<SyncResult['current']>;
  message?: string;
}

export interface MetaItem { key: string; value: unknown }

export class LedgerDatabase extends Dexie {
  snapshots!: Table<LocalSnapshot, string>;
  outbox!: Table<OutboxItem, number>;
  conflicts!: Table<ConflictItem, string>;
  meta!: Table<MetaItem, string>;

  constructor() {
    super('pocket-ledger-cloud');
    this.version(1).stores({
      snapshots: '&userId, updatedAt',
      outbox: '++order, &operationId, userId, kind, entityId, inFlight, [userId+kind+entityId]',
      conflicts: '&operationId, userId',
      meta: '&key',
    });
  }
}

export const localDb = new LedgerDatabase();

export const dataOf = (value: unknown): CloudData => {
  const state = value as CloudData;
  return {
    books: state.books, accounts: state.accounts, categories: state.categories, txns: state.txns,
    templates: state.templates, recurrences: state.recurrences, budgets: state.budgets,
  };
};
