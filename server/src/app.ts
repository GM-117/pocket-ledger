import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import argon2 from 'argon2';
import { z } from 'zod';
import { loginSchema, pushSchema, type Backup } from '@pocket-ledger/shared';
import { config } from './config.js';
import { prisma } from './db.js';
import { createSession, currentUser, destroySession, requireUser } from './auth.js';
import { getSnapshot } from './serializers.js';
import { processPush, pullChanges } from './sync.js';
import { runDueRecurrences } from './recurrences.js';

export async function ensureAdmin() {
  if (await prisma.user.count()) return;
  await prisma.user.create({ data: {
    username: config.adminUsername,
    passwordHash: await argon2.hash(config.adminPassword, { type: argon2.argon2id }),
  } });
}

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: config.bodyLimit, trustProxy: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
  });
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' || !request.headers.origin) return;
    const expected = `${request.protocol}://${request.headers.host}`;
    if (request.headers.origin !== expected) return reply.code(403).send({ error: 'CSRF_REJECTED' });
  });

  app.get('/health/live', async () => ({ status: 'ok' }));
  app.get('/health/ready', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'ready' };
  });

  app.post('/api/auth/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_INPUT' });
    const user = await prisma.user.findUnique({ where: { username: parsed.data.username } });
    if (!user || !(await argon2.verify(user.passwordHash, parsed.data.password))) {
      return reply.code(401).send({ error: 'INVALID_CREDENTIALS', message: '用户名或密码错误' });
    }
    await createSession(user.id, reply);
    return { user: { id: user.id, username: user.username } };
  });
  app.get('/api/auth/session', async (request) => ({ user: await currentUser(request) }));
  app.post('/api/auth/logout', async (request, reply) => {
    await destroySession(request, reply);
    return { ok: true };
  });

  app.get('/api/sync/bootstrap', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;
    await runDueRecurrences(user.id);
    return getSnapshot(prisma, user.id);
  });
  app.post('/api/sync/push', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;
    const parsed = pushSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_INPUT' });
    return { results: await processPush(prisma, user.id, parsed.data.operations) };
  });
  app.get('/api/sync/pull', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;
    const query = z.object({ cursor: z.coerce.number().int().nonnegative().default(0), limit: z.coerce.number().int().min(1).max(500).default(200) }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'INVALID_INPUT' });
    return pullChanges(prisma, user.id, query.data.cursor, query.data.limit);
  });
  app.get('/api/data/export', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;
    const snapshot = await getSnapshot(prisma, user.id);
    const backup: Backup = { app: 'pocket-ledger', schemaVersion: 3, exportedAt: new Date().toISOString(), ...snapshot.data };
    reply.header('Content-Disposition', `attachment; filename="pocket-ledger-${new Date().toISOString().slice(0, 10)}.json"`);
    return backup;
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'request failed');
    if (reply.sent) return;
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: '服务端处理失败' });
  });
  return app;
}
