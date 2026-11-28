import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { shanghaiToday, stepDate, toCents, type Recurrence } from '@pocket-ledger/shared';
import { prisma } from './db.js';
import { serializeEntity } from './serializers.js';
import { recordChange } from './sync.js';

const utcDate = (date: string) => new Date(`${date}T00:00:00.000Z`);
const isoDay = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

async function runRule(ruleId: string, today: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`recurrence:${ruleId}`}))`;
    const rule = await tx.recurrence.findUnique({ where: { id: ruleId } });
    if (!rule?.enabled) return;
    const start = isoDay(rule.startDate)!;
    const previous = isoDay(rule.lastGenerated);
    const dates: string[] = [];
    let date = start;
    let guard = 0;
    while (date <= today && guard++ < 500) {
      if (!previous || date > previous) dates.push(date);
      date = stepDate(date, rule.freq as Recurrence['freq']);
    }
    const due = dates.slice(-60);
    if (!due.length) return;
    let progress = previous;
    for (const dueDate of due) {
      const key = { recurrenceId: rule.id, date: utcDate(dueDate) };
      const exists = await tx.transaction.findUnique({ where: { recurrenceId_date: key } });
      if (!exists) {
        const data = {
          id: randomUUID(), userId: rule.userId, bookId: rule.bookId, accountId: rule.accountId,
          categoryId: rule.categoryId, type: rule.type, amount: rule.amount, date: utcDate(dueDate),
          note: rule.note, createdAt: new Date().toISOString(), recurrenceId: rule.id, version: 1,
        };
        try {
          const txn = await tx.transaction.create({ data });
          await recordChange(tx, rule.userId, 'txn', 'upsert', txn.id, 1, serializeEntity('txn', txn));
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
        }
      }
      progress = dueDate;
    }
    if (progress !== previous) {
      const updated = await tx.recurrence.update({ where: { id: rule.id }, data: { lastGenerated: utcDate(progress!), version: { increment: 1 } } });
      await recordChange(tx, rule.userId, 'recurrence', 'upsert', rule.id, updated.version, serializeEntity('recurrence', updated));
    }
  });
}

export async function runDueRecurrences(userId?: string, now = new Date()) {
  const rules = await prisma.recurrence.findMany({ where: { enabled: true, ...(userId ? { userId } : {}) }, select: { id: true } });
  for (const rule of rules) await runRule(rule.id, shanghaiToday(now));
}

export function startRecurrenceScheduler() {
  let lastDay = '';
  const run = async () => {
    const today = shanghaiToday();
    if (today === lastDay) return;
    await runDueRecurrences();
    lastDay = today;
  };
  void run().catch(() => undefined);
  const timer = setInterval(() => void run().catch(() => undefined), 60 * 60 * 1000);
  timer.unref();
}
