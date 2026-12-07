import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { hashPassword, tables as t, verifyPassword, type Database } from '@cs/database';
import { loginSchema, passwordSchema, scopeKey } from '@cs/shared';
import type { Config } from '../config';
import { authenticate, loadScope, newRefreshToken, sha256 } from '../lib/auth';
import { badRequest, conflict, unauthorized } from '../lib/errors';

/** Hash giả để so sánh khi username không tồn tại (chống dò tài khoản theo thời gian phản hồi). */
let dummyHash: Promise<string> | null = null;

export function authRoutes(app: FastifyInstance, db: Database, config: Config) {
  const auth = authenticate(db);

  async function issueTokens(req: FastifyRequest, userId: string, deviceId: string, existingSessionId?: string) {
    const scope = (await loadScope(db, userId))!;
    const refresh = newRefreshToken();
    const expiresAt = new Date(Date.now() + config.REFRESH_TOKEN_DAYS * 86400_000).toISOString();
    let sessionId = existingSessionId;
    if (sessionId) {
      await db.update(t.sessions).set({ refreshHash: sha256(refresh), lastUsedAt: new Date().toISOString(), expiresAt }).where(eq(t.sessions.id, sessionId));
    } else {
      const [s] = await db.insert(t.sessions).values({ userId, deviceId, refreshHash: sha256(refresh), expiresAt, ip: req.ip }).returning({ id: t.sessions.id });
      sessionId = s.id;
    }
    const accessToken = app.jwt.sign({ sub: userId, tv: scope.tokenVersion, sid: sessionId }, { expiresIn: config.ACCESS_TOKEN_TTL });
    const { active: _a, tokenVersion: _tv, ...user } = scope;
    return {
      accessToken,
      refreshToken: refresh,
      refreshExpiresAt: expiresAt,
      user,
      scopeKey: scopeKey(scope),
      offlineSessionDays: config.OFFLINE_SESSION_DAYS,
      serverTime: new Date().toISOString(),
    };
  }

  async function upsertDevice(deviceId: string, userId: string, name: string | undefined, ua: string | undefined) {
    await db
      .insert(t.devices)
      .values({ id: deviceId, userId, name: name ?? null, userAgent: ua ?? null })
      .onConflictDoUpdate({ target: t.devices.id, set: { userId, name: name ?? null, userAgent: ua ?? null, lastSeenAt: new Date().toISOString() } });
  }

  // ---------------------------------------------------------- Thiết lập lần đầu
  app.get('/v1/setup/status', async () => {
    const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM users`)).rows as Array<{ n: number }>;
    return { needsAdmin: n === 0 };
  });

  app.post('/v1/setup/admin', { config: { rateLimit: { max: config.LOGIN_RATE_LIMIT, timeWindow: '1 minute' } } }, async (req) => {
    const body = z.object({ username: z.string().trim().min(1).max(60), password: passwordSchema, deviceId: z.string().min(8).max(100) }).parse(req.body);
    const created = await db.transaction(async (tx) => {
      await tx.execute(sql`LOCK TABLE users IN EXCLUSIVE MODE`);
      const [{ n }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM users`)).rows as Array<{ n: number }>;
      if (n > 0) throw conflict('Hệ thống đã có tài khoản Admin');
      const [u] = await tx.insert(t.users).values({ username: body.username, passwordHash: await hashPassword(body.password) }).returning({ id: t.users.id });
      await tx.insert(t.userRoles).values({ userId: u.id, roleCode: 'admin' });
      return u.id;
    });
    await upsertDevice(body.deviceId, created, undefined, req.headers['user-agent']);
    return issueTokens(req, created, body.deviceId);
  });

  // ---------------------------------------------------------- Đăng nhập
  app.post('/v1/auth/login', { config: { rateLimit: { max: config.LOGIN_RATE_LIMIT, timeWindow: '1 minute' } } }, async (req) => {
    const body = loginSchema.parse(req.body);
    const [u] = await db.select().from(t.users).where(sql`lower(${t.users.username}) = lower(${body.username})`);
    if (!u) {
      dummyHash ??= hashPassword('dummy-password-for-timing');
      await verifyPassword(body.password, await dummyHash);
      throw unauthorized('Tên đăng nhập hoặc mật khẩu không đúng');
    }
    if (!(await verifyPassword(body.password, u.passwordHash))) throw unauthorized('Tên đăng nhập hoặc mật khẩu không đúng');
    if (!u.active) throw unauthorized('Tài khoản đã bị khóa');
    await db.update(t.users).set({ lastLoginAt: new Date().toISOString() }).where(eq(t.users.id, u.id));
    await upsertDevice(body.deviceId, u.id, body.deviceName, req.headers['user-agent']);
    await db.insert(t.auditLogs).values({ userId: u.id, deviceId: body.deviceId, action: 'login', ip: req.ip });
    return issueTokens(req, u.id, body.deviceId);
  });

  // Refresh token xoay vòng (rotation): mỗi lần refresh cấp token mới, token cũ hết hiệu lực
  app.post('/v1/auth/refresh', async (req) => {
    const body = z.object({ refreshToken: z.string().min(10), deviceId: z.string().min(8).max(100) }).parse(req.body);
    const now = new Date().toISOString();
    const [s] = await db
      .select()
      .from(t.sessions)
      .where(and(eq(t.sessions.refreshHash, sha256(body.refreshToken)), isNull(t.sessions.revokedAt), gt(t.sessions.expiresAt, now)));
    if (!s) throw unauthorized();
    const scope = await loadScope(db, s.userId);
    if (!scope?.active) throw unauthorized('Tài khoản đã bị khóa');
    return issueTokens(req, s.userId, body.deviceId, s.id);
  });

  app.post('/v1/auth/logout', { preHandler: auth }, async (req) => {
    await db.update(t.sessions).set({ revokedAt: new Date().toISOString() }).where(eq(t.sessions.id, req.sessionId));
    await db.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'logout', ip: req.ip });
    return { ok: true };
  });

  app.get('/v1/auth/me', { preHandler: auth }, async (req) => {
    return { user: req.scope, scopeKey: scopeKey(req.scope), offlineSessionDays: config.OFFLINE_SESSION_DAYS, serverTime: new Date().toISOString() };
  });

  app.post('/v1/auth/change-password', { preHandler: auth }, async (req) => {
    const body = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema }).parse(req.body);
    const [u] = await db.select().from(t.users).where(eq(t.users.id, req.scope.userId));
    if (!(await verifyPassword(body.currentPassword, u.passwordHash))) throw badRequest('Mật khẩu hiện tại không đúng');
    await db
      .update(t.users)
      .set({ passwordHash: await hashPassword(body.newPassword), tokenVersion: u.tokenVersion + 1, passwordChangedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
      .where(eq(t.users.id, u.id));
    // Thu hồi các phiên khác, giữ phiên hiện tại (cấp token mới)
    await db.update(t.sessions).set({ revokedAt: new Date().toISOString() }).where(and(eq(t.sessions.userId, u.id), sql`id <> ${req.sessionId}`));
    await db.insert(t.auditLogs).values({ userId: u.id, action: 'change_password', ip: req.ip });
    const [s] = await db.select().from(t.sessions).where(eq(t.sessions.id, req.sessionId));
    return issueTokens(req, u.id, s?.deviceId ?? 'unknown-device', req.sessionId);
  });
}
