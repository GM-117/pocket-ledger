import { z } from 'zod';

const id = z.string().min(1).max(128);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().finite().min(-1_000_000_000_000).max(1_000_000_000_000).multipleOf(0.01);
const text = z.string().max(5000);

export const bookSchema = z.object({
  id, name: z.string().trim().min(1).max(100), emoji: z.string().max(32), color: z.string().max(32), createdAt: z.string().max(64),
}).strict();
export const accountSchema = z.object({
  id, bookId: id, name: z.string().trim().min(1).max(100), emoji: z.string().max(32),
  type: z.enum(['asset', 'liability']), initialBalance: money, createdAt: z.string().max(64),
  kind: z.enum(['fund', 'credit', 'recharge', 'invest', 'receivable', 'payable']),
  subtype: z.string().max(64), note: text.optional(), includeInNet: z.boolean(), canSelect: z.boolean(),
  lendDate: isoDate.optional(),
}).strict();
export const categorySchema = z.object({
  id, name: z.string().trim().min(1).max(100), emoji: z.string().max(32),
  type: z.enum(['expense', 'income']), hidden: z.boolean().optional(),
}).strict();
export const txnSchema = z.object({
  id, bookId: id, accountId: id, toAccountId: id.optional(), categoryId: id,
  type: z.enum(['expense', 'income', 'transfer', 'adjust']), amount: money.nonnegative(), date: isoDate,
  note: z.string().max(5000), createdAt: z.string().max(64), tags: z.array(z.string().max(100)).max(50).optional(),
  reimb: z.enum(['none', 'pending', 'done']).optional(), refundForId: id.optional(), recurrenceId: id.optional(),
}).strict();
export const templateSchema = z.object({
  id, name: z.string().trim().min(1).max(100), type: z.enum(['expense', 'income']), amount: money.nonnegative(),
  categoryId: id, accountId: id, bookId: id, note: z.string().max(5000),
}).strict();
export const recurrenceSchema = z.object({
  id, bookId: id, accountId: id, categoryId: id, type: z.enum(['expense', 'income']), amount: money.nonnegative(),
  note: z.string().max(5000), freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']), startDate: isoDate,
  lastGenerated: isoDate.nullable(), enabled: z.boolean(),
}).strict();
export const budgetSchema = z.object({ bookId: id, amount: money.positive() }).strict();

export const cloudDataSchema = z.object({
  books: z.array(bookSchema), accounts: z.array(accountSchema), categories: z.array(categorySchema),
  txns: z.array(txnSchema), templates: z.array(templateSchema), recurrences: z.array(recurrenceSchema),
  budgets: z.record(z.string(), money.positive()),
}).strict();

export const backupSchema = cloudDataSchema.extend({
  app: z.literal('pocket-ledger'), schemaVersion: z.literal(3), exportedAt: z.string().datetime(),
}).strict();

export const entityKindSchema = z.enum(['book', 'account', 'category', 'txn', 'template', 'recurrence', 'budget']);
export type EntityKind = z.infer<typeof entityKindSchema>;
export const syncOperationSchema = z.object({
  operationId: z.string().uuid(), kind: entityKindSchema, action: z.enum(['upsert', 'delete']),
  entityId: id, baseVersion: z.number().int().nonnegative(), payload: z.unknown().optional(),
}).strict();
export const pushSchema = z.object({ operations: z.array(syncOperationSchema).min(1).max(100) }).strict();
export const loginSchema = z.object({ username: z.string().trim().min(1).max(128), password: z.string().min(1).max(256) }).strict();

export type Book = z.infer<typeof bookSchema>;
export type Account = z.infer<typeof accountSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Txn = z.infer<typeof txnSchema>;
export type Template = z.infer<typeof templateSchema>;
export type Recurrence = z.infer<typeof recurrenceSchema>;
export type Budget = z.infer<typeof budgetSchema>;
export type CloudData = z.infer<typeof cloudDataSchema>;
export type Backup = z.infer<typeof backupSchema>;
export type SyncOperation = z.infer<typeof syncOperationSchema>;

export interface SyncChange {
  seq: number;
  kind: EntityKind;
  action: 'upsert' | 'delete';
  entityId: string;
  version: number;
  payload: unknown | null;
}

export interface CloudSnapshot {
  data: CloudData;
  versions: Record<string, number>;
  cursor: number;
}

export interface SyncResult {
  operationId: string;
  status: 'applied' | 'duplicate' | 'conflict' | 'error';
  current?: { version: number; payload: unknown | null };
  message?: string;
}

export interface AuthUser { id: string; username: string }

export const EMPTY_CLOUD_DATA: CloudData = {
  books: [], accounts: [], categories: [], txns: [], templates: [], recurrences: [], budgets: {},
};

export const versionKey = (kind: EntityKind, entityId: string) => `${kind}:${entityId}`;

export function toCents(value: number): number {
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents)) throw new Error('金额超出安全范围');
  return cents;
}

export function fromCents(value: number | bigint): number {
  return Number(value) / 100;
}

export function stepDate(date: string, freq: Recurrence['freq']): string {
  const [y, m, d] = date.split('-').map(Number);
  const months = freq === 'daily' ? 0 : freq === 'weekly' ? 0 : freq === 'monthly' ? 1 : 12;
  if (freq === 'daily' || freq === 'weekly') {
    const value = new Date(Date.UTC(y, m - 1, d + (freq === 'daily' ? 1 : 7), 12));
    return value.toISOString().slice(0, 10);
  }
  const first = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

export function shanghaiToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
