import {
  accountSchema, bookSchema, budgetSchema, categorySchema, recurrenceSchema, templateSchema, toCents, txnSchema,
  type EntityKind, type SyncChange, type SyncOperation, type SyncResult,
} from '@pocket-ledger/shared';
import { Prisma, type PrismaClient } from '@prisma/client';
import { serializeEntity } from './serializers.js';

type Db = Prisma.TransactionClient;
const utcDate = (date: string) => new Date(`${date}T00:00:00.000Z`);

function parsePayload(kind: EntityKind, payload: unknown) {
  const schema = { book: bookSchema, account: accountSchema, category: categorySchema, txn: txnSchema,
    template: templateSchema, recurrence: recurrenceSchema, budget: budgetSchema }[kind];
  return schema.safeParse(payload);
}

export async function findEntity(db: Db, kind: EntityKind, id: string, userId: string): Promise<unknown | null> {
  switch (kind) {
    case 'book': return db.book.findFirst({ where: { id, userId } });
    case 'account': return db.account.findFirst({ where: { id, userId } });
    case 'category': return db.category.findFirst({ where: { id, userId } });
    case 'txn': return db.transaction.findFirst({ where: { id, userId } });
    case 'template': return db.template.findFirst({ where: { id, userId } });
    case 'recurrence': return db.recurrence.findFirst({ where: { id, userId } });
    case 'budget': return db.budget.findFirst({ where: { bookId: id, book: { userId } } });
  }
}

async function assertNoForeignId(db: Db, kind: EntityKind, id: string, userId: string) {
  let ownerId: string | undefined;
  if (kind === 'book') ownerId = (await db.book.findUnique({ where: { id } }))?.userId;
  else if (kind === 'account') ownerId = (await db.account.findUnique({ where: { id } }))?.userId;
  else if (kind === 'category') ownerId = (await db.category.findUnique({ where: { id } }))?.userId;
  else if (kind === 'txn') ownerId = (await db.transaction.findUnique({ where: { id } }))?.userId;
  else if (kind === 'template') ownerId = (await db.template.findUnique({ where: { id } }))?.userId;
  else if (kind === 'recurrence') ownerId = (await db.recurrence.findUnique({ where: { id } }))?.userId;
  else {
    const row = await db.budget.findUnique({ where: { bookId: id }, include: { book: true } });
    ownerId = row?.book.userId;
  }
  if (ownerId && ownerId !== userId) throw new Error('资源标识不可用');
}

async function assertReferences(db: Db, kind: EntityKind, payload: unknown, userId: string) {
  const missing = async (condition: boolean, message: string) => { if (condition) throw new Error(message); };
  if (kind === 'account') {
    const p = payload as ReturnType<typeof accountSchema.parse>;
    await missing(!(await db.book.findFirst({ where: { id: p.bookId, userId } })), '账户所属账本不存在');
  } else if (kind === 'txn') {
    const p = payload as ReturnType<typeof txnSchema.parse>;
    const [book, account, category, toAccount] = await Promise.all([
      db.book.findFirst({ where: { id: p.bookId, userId } }),
      db.account.findFirst({ where: { id: p.accountId, userId } }),
      db.category.findFirst({ where: { id: p.categoryId, userId } }),
      p.toAccountId ? db.account.findFirst({ where: { id: p.toAccountId, userId } }) : Promise.resolve(true),
    ]);
    await missing(!book || !account || !category || !toAccount, '流水引用的账本、账户或分类不存在');
  } else if (kind === 'template' || kind === 'recurrence') {
    const p = payload as { bookId: string; accountId: string; categoryId: string };
    const [book, account, category] = await Promise.all([
      db.book.findFirst({ where: { id: p.bookId, userId } }),
      db.account.findFirst({ where: { id: p.accountId, userId } }),
      db.category.findFirst({ where: { id: p.categoryId, userId } }),
    ]);
    await missing(!book || !account || !category, '规则引用的账本、账户或分类不存在');
  } else if (kind === 'budget') {
    const p = payload as ReturnType<typeof budgetSchema.parse>;
    await missing(!(await db.book.findFirst({ where: { id: p.bookId, userId } })), '预算所属账本不存在');
  }
}

export async function recordChange(db: Db, userId: string, kind: EntityKind, action: 'upsert' | 'delete', entityId: string, version: number, payload: unknown | null) {
  await db.syncChange.create({ data: { userId, kind, action, entityId, version, payload: payload === null ? Prisma.JsonNull : payload as Prisma.InputJsonValue } });
}

async function upsert(db: Db, userId: string, kind: EntityKind, payload: unknown, version: number) {
  await assertReferences(db, kind, payload, userId);
  switch (kind) {
    case 'book': {
      const p = bookSchema.parse(payload);
      const data = { id: p.id, userId, name: p.name, emoji: p.emoji, color: p.color, createdAt: p.createdAt, version };
      await db.book.upsert({ where: { id: p.id }, create: data, update: data });
      break;
    }
    case 'account': {
      const p = accountSchema.parse(payload);
      const data = { id: p.id, userId, bookId: p.bookId, name: p.name, emoji: p.emoji, type: p.type,
        initialBalance: toCents(p.initialBalance), createdAt: p.createdAt, kind: p.kind, subtype: p.subtype,
        note: p.note, includeInNet: p.includeInNet, canSelect: p.canSelect,
        lendDate: p.lendDate ? utcDate(p.lendDate) : null, version };
      await db.account.upsert({ where: { id: p.id }, create: data, update: data });
      break;
    }
    case 'category': {
      const p = categorySchema.parse(payload);
      const data = { id: p.id, userId, name: p.name, emoji: p.emoji, type: p.type, hidden: p.hidden, version };
      await db.category.upsert({ where: { id: p.id }, create: data, update: data });
      break;
    }
    case 'txn': {
      const p = txnSchema.parse(payload);
      const data = { id: p.id, userId, bookId: p.bookId, accountId: p.accountId, toAccountId: p.toAccountId,
        categoryId: p.categoryId, type: p.type, amount: toCents(p.amount), date: utcDate(p.date), note: p.note,
        createdAt: p.createdAt, tags: p.tags, reimb: p.reimb, refundForId: p.refundForId,
        recurrenceId: p.recurrenceId, version };
      await db.transaction.upsert({ where: { id: p.id }, create: data, update: data });
      break;
    }
    case 'template': {
      const p = templateSchema.parse(payload);
      const data = { id: p.id, userId, name: p.name, type: p.type, amount: toCents(p.amount),
        categoryId: p.categoryId, accountId: p.accountId, bookId: p.bookId, note: p.note, version };
      await db.template.upsert({ where: { id: p.id }, create: data, update: data });
      break;
    }
    case 'recurrence': {
      const p = recurrenceSchema.parse(payload);
      const data = { id: p.id, userId, bookId: p.bookId, accountId: p.accountId, categoryId: p.categoryId,
        type: p.type, amount: toCents(p.amount), note: p.note, freq: p.freq, startDate: utcDate(p.startDate),
        lastGenerated: p.lastGenerated ? utcDate(p.lastGenerated) : null, enabled: p.enabled, version };
      await db.recurrence.upsert({ where: { id: p.id }, create: data, update: data });
      break;
    }
    case 'budget': {
      const p = budgetSchema.parse(payload);
      const data = { bookId: p.bookId, amount: toCents(p.amount), version };
      await db.budget.upsert({ where: { bookId: p.bookId }, create: data, update: data });
      break;
    }
  }
  const row = await findEntity(db, kind, kind === 'budget' ? (payload as { bookId: string }).bookId : (payload as { id: string }).id, userId);
  await recordChange(db, userId, kind, 'upsert', kind === 'budget' ? (payload as { bookId: string }).bookId : (payload as { id: string }).id, version, serializeEntity(kind, row));
}

async function deleteWithChanges(db: Db, userId: string, kind: EntityKind, id: string, row: unknown) {
  const version = (row as { version: number }).version + 1;
  if (kind === 'book') {
    const [accounts, txns, templates, recurrences, budget] = await Promise.all([
      db.account.findMany({ where: { bookId: id, userId } }), db.transaction.findMany({ where: { bookId: id, userId } }),
      db.template.findMany({ where: { bookId: id, userId } }), db.recurrence.findMany({ where: { bookId: id, userId } }),
      db.budget.findUnique({ where: { bookId: id } }),
    ]);
    await db.transaction.deleteMany({ where: { bookId: id, userId } });
    await db.template.deleteMany({ where: { bookId: id, userId } });
    await db.recurrence.deleteMany({ where: { bookId: id, userId } });
    await db.account.deleteMany({ where: { bookId: id, userId } });
    await db.budget.deleteMany({ where: { bookId: id } });
    await db.book.delete({ where: { id } });
    for (const [childKind, rows] of [['txn', txns], ['template', templates], ['recurrence', recurrences], ['account', accounts]] as const) {
      for (const child of rows) await recordChange(db, userId, childKind, 'delete', child.id, child.version + 1, null);
    }
    if (budget) await recordChange(db, userId, 'budget', 'delete', id, budget.version + 1, null);
  } else if (kind === 'account') {
    const [txns, templates, recurrences] = await Promise.all([
      db.transaction.findMany({ where: { userId, OR: [{ accountId: id }, { toAccountId: id }] } }),
      db.template.findMany({ where: { userId, accountId: id } }), db.recurrence.findMany({ where: { userId, accountId: id } }),
    ]);
    await db.transaction.deleteMany({ where: { userId, OR: [{ accountId: id }, { toAccountId: id }] } });
    await db.template.deleteMany({ where: { userId, accountId: id } });
    await db.recurrence.deleteMany({ where: { userId, accountId: id } });
    await db.account.delete({ where: { id } });
    for (const t of txns) await recordChange(db, userId, 'txn', 'delete', t.id, t.version + 1, null);
    for (const t of templates) await recordChange(db, userId, 'template', 'delete', t.id, t.version + 1, null);
    for (const r of recurrences) await recordChange(db, userId, 'recurrence', 'delete', r.id, r.version + 1, null);
  } else {
    if (kind === 'category') {
      const used = await db.transaction.findFirst({ where: { categoryId: id, userId } });
      if (used) throw new Error('该分类仍有流水引用，不能删除');
    }
    const delegate = { txn: db.transaction, template: db.template, recurrence: db.recurrence, budget: db.budget, category: db.category } as const;
    if (kind === 'txn') await delegate.txn.delete({ where: { id } });
    else if (kind === 'template') await delegate.template.delete({ where: { id } });
    else if (kind === 'recurrence') await delegate.recurrence.delete({ where: { id } });
    else if (kind === 'category') await delegate.category.delete({ where: { id } });
    else if (kind === 'budget') await delegate.budget.delete({ where: { bookId: id } });
  }
  await recordChange(db, userId, kind, 'delete', id, version, null);
}

async function processOne(db: PrismaClient, userId: string, operation: SyncOperation): Promise<SyncResult> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`sync:${userId}`}))`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`${userId}:${operation.operationId}`}))`;
    const previous = await tx.appliedOperation.findUnique({ where: { userId_operationId: { userId, operationId: operation.operationId } } });
    if (previous) return { ...(previous.result as unknown as SyncResult), status: 'duplicate' };
    let result: SyncResult;
    const parsed = operation.action === 'upsert' ? parsePayload(operation.kind, operation.payload) : null;
    if (parsed && !parsed.success) result = { operationId: operation.operationId, status: 'error', message: '数据格式校验失败' };
    else {
      const id = operation.entityId;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`entity:${userId}:${operation.kind}:${id}`}))`;
      await assertNoForeignId(tx, operation.kind, id, userId);
      const row = await findEntity(tx, operation.kind, id, userId);
      const currentVersion = row ? (row as { version: number }).version : 0;
      if (row && currentVersion !== operation.baseVersion) {
        result = { operationId: operation.operationId, status: 'conflict', current: { version: currentVersion, payload: serializeEntity(operation.kind, row) } };
      } else if (!row && operation.action === 'upsert' && operation.baseVersion !== 0) {
        const latest = await tx.syncChange.findFirst({ where: { userId, kind: operation.kind, entityId: id }, orderBy: { seq: 'desc' } });
        result = { operationId: operation.operationId, status: 'conflict', current: {
          version: latest?.version ?? operation.baseVersion + 1, payload: latest?.action === 'delete' ? null : latest?.payload ?? null,
        } };
      } else {
        const version = currentVersion + 1;
        if (operation.action === 'upsert' && parsed?.success) await upsert(tx, userId, operation.kind, parsed.data, version);
        else if (operation.action === 'delete' && row) await deleteWithChanges(tx, userId, operation.kind, id, row);
        result = { operationId: operation.operationId, status: 'applied' };
      }
    }
    await tx.appliedOperation.create({ data: { userId, operationId: operation.operationId, result: result as unknown as Prisma.InputJsonValue } });
    return result;
  });
}

export async function processPush(db: PrismaClient, userId: string, operations: SyncOperation[]): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const operation of operations) {
    try {
      results.push(await processOne(db, userId, operation));
    } catch (error) {
      results.push({ operationId: operation.operationId, status: 'error', message: error instanceof Error ? error.message : '服务端处理失败' });
    }
  }
  return results;
}

export async function pullChanges(db: PrismaClient, userId: string, cursor: number, limit: number): Promise<{ changes: SyncChange[]; nextCursor: number; hasMore: boolean }> {
  const rows = await db.syncChange.findMany({ where: { userId, seq: { gt: BigInt(cursor) } }, orderBy: { seq: 'asc' }, take: limit + 1 });
  const page = rows.slice(0, limit);
  return {
    changes: page.map((r) => ({ seq: Number(r.seq), kind: r.kind as EntityKind, action: r.action as 'upsert' | 'delete', entityId: r.entityId, version: r.version, payload: r.payload })),
    nextCursor: Number(page.at(-1)?.seq ?? cursor), hasMore: rows.length > limit,
  };
}
