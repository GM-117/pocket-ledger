import type {
  Book, Account, Category, Transaction, Template, Recurrence, Budget,
} from '@prisma/client';
import { fromCents, versionKey, type CloudData, type CloudSnapshot, type EntityKind } from '@pocket-ledger/shared';
import type { PrismaClient } from '@prisma/client';

const day = (value: Date | null) => value ? value.toISOString().slice(0, 10) : undefined;

export function serializeEntity(kind: EntityKind, row: unknown): unknown {
  if (!row) return null;
  switch (kind) {
    case 'book': {
      const { id, name, emoji, color, createdAt } = row as Book;
      return { id, name, emoji, color, createdAt };
    }
    case 'account': {
      const r = row as Account;
      return {
        id: r.id, bookId: r.bookId, name: r.name, emoji: r.emoji, type: r.type,
        initialBalance: fromCents(r.initialBalance), createdAt: r.createdAt, kind: r.kind,
        subtype: r.subtype, note: r.note ?? undefined, includeInNet: r.includeInNet,
        canSelect: r.canSelect, lendDate: day(r.lendDate),
      };
    }
    case 'category': {
      const { id, name, emoji, type, hidden } = row as Category;
      return { id, name, emoji, type, hidden: hidden ?? undefined };
    }
    case 'txn': {
      const r = row as Transaction;
      return {
        id: r.id, bookId: r.bookId, accountId: r.accountId, toAccountId: r.toAccountId ?? undefined,
        categoryId: r.categoryId, type: r.type, amount: fromCents(r.amount), date: day(r.date),
        note: r.note, createdAt: r.createdAt, tags: r.tags ?? undefined, reimb: r.reimb ?? undefined,
        refundForId: r.refundForId ?? undefined, recurrenceId: r.recurrenceId ?? undefined,
      };
    }
    case 'template': {
      const r = row as Template;
      return {
        id: r.id, name: r.name, type: r.type, amount: fromCents(r.amount), categoryId: r.categoryId,
        accountId: r.accountId, bookId: r.bookId, note: r.note,
      };
    }
    case 'recurrence': {
      const r = row as Recurrence;
      return {
        id: r.id, bookId: r.bookId, accountId: r.accountId, categoryId: r.categoryId, type: r.type,
        amount: fromCents(r.amount), note: r.note, freq: r.freq, startDate: day(r.startDate),
        lastGenerated: day(r.lastGenerated) ?? null, enabled: r.enabled,
      };
    }
    case 'budget': {
      const r = row as Budget;
      return { bookId: r.bookId, amount: fromCents(r.amount) };
    }
  }
}

export function entityVersion(kind: EntityKind, row: unknown): number {
  return (row as { version: number }).version;
}

export async function getSnapshot(db: PrismaClient, userId: string): Promise<CloudSnapshot> {
  const [books, accounts, categories, txns, templates, recurrences, budgets, latest] = await Promise.all([
    db.book.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    db.account.findMany({ where: { userId } }),
    db.category.findMany({ where: { userId } }),
    db.transaction.findMany({ where: { userId } }),
    db.template.findMany({ where: { userId } }),
    db.recurrence.findMany({ where: { userId } }),
    db.budget.findMany({ where: { book: { userId } } }),
    db.syncChange.findFirst({ where: { userId }, orderBy: { seq: 'desc' }, select: { seq: true } }),
  ]);
  const data: CloudData = {
    books: books.map((r) => serializeEntity('book', r) as CloudData['books'][number]),
    accounts: accounts.map((r) => serializeEntity('account', r) as CloudData['accounts'][number]),
    categories: categories.map((r) => serializeEntity('category', r) as CloudData['categories'][number]),
    txns: txns.map((r) => serializeEntity('txn', r) as CloudData['txns'][number]),
    templates: templates.map((r) => serializeEntity('template', r) as CloudData['templates'][number]),
    recurrences: recurrences.map((r) => serializeEntity('recurrence', r) as CloudData['recurrences'][number]),
    budgets: Object.fromEntries(budgets.map((r) => [r.bookId, fromCents(r.amount)])),
  };
  const versions: Record<string, number> = {};
  const groups: [EntityKind, { id?: string; bookId?: string; version: number }[]][] = [
    ['book', books], ['account', accounts], ['category', categories], ['txn', txns],
    ['template', templates], ['recurrence', recurrences], ['budget', budgets],
  ];
  for (const [kind, rows] of groups) {
    for (const row of rows) versions[versionKey(kind, kind === 'budget' ? row.bookId! : row.id!)] = row.version;
  }
  return { data, versions, cursor: Number(latest?.seq ?? 0) };
}
