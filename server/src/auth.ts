import { randomUUID, createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUser } from '@pocket-ledger/shared';
import { prisma } from './db.js';
import { config } from './config.js';

export const SESSION_COOKIE = 'pl_session';
const DAY = 24 * 60 * 60 * 1000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(userId: string, reply: FastifyReply) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * DAY);
  await prisma.session.create({ data: { tokenHash: hashToken(token), userId, expiresAt } });
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure,
    expires: expiresAt,
  });
}

export async function currentUser(request: FastifyRequest): Promise<AuthUser | null> {
  const token = request.cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) }, include: { user: true },
  });
  if (!session || session.expiresAt <= new Date()) {
    if (session) await prisma.session.delete({ where: { tokenHash: session.tokenHash } }).catch(() => undefined);
    return null;
  }
  return { id: session.user.id, username: session.user.username };
}

export async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<AuthUser | null> {
  const user = await currentUser(request);
  if (!user) await reply.code(401).send({ error: 'UNAUTHORIZED', message: '登录已失效，请重新登录' });
  return user;
}

export async function destroySession(request: FastifyRequest, reply: FastifyReply) {
  const token = request.cookies[SESSION_COOKIE];
  if (token) await prisma.session.delete({ where: { tokenHash: hashToken(token) } }).catch(() => undefined);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export const newOperationId = () => randomUUID();
