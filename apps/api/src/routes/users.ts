import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword, tables as t, type Database } from '@cs/database';
import { createUserSchema, isTeamRole, passwordSchema, updateUserSchema } from '@cs/shared';
import { authenticate, requirePermission } from '../lib/auth';
import { badRequest, notFound, pgCode } from '../lib/errors';

const idParam = z.object({ id: z.uuid() });
/** Tổ + phạm vi số phần cây chỉ áp dụng cho Tổ trưởng / Nhóm trưởng. */
const teamFields = (b: { role: string; teamCode: string | null; pcFrom: number | null; pcTo: number | null }) =>
  isTeamRole(b.role) ? { teamCode: b.teamCode, pcFrom: b.pcFrom, pcTo: b.pcTo } : { teamCode: null, pcFrom: null, pcTo: null };

export function userRoutes(app: FastifyInstance, db: Database) {
  const pre = [authenticate(db), requirePermission('users.manage')];

  async function assertTeam(code: string | null) {
    if (!code) return;
    const [team] = await db.select().from(t.teams).where(eq(t.teams.code, code));
    if (!team) throw badRequest('Tổ không tồn tại');
  }

  app.get('/v1/users', { preHandler: pre }, async () => {
    const res = await db.execute(sql`
      SELECT u.id, u.username, u.team_code AS "teamCode", u.pc_from AS "pcFrom", u.pc_to AS "pcTo", u.active, u.last_login_at AS "lastLoginAt", u.created_at AS "createdAt",
             coalesce(array_agg(ur.role_code) FILTER (WHERE ur.role_code IS NOT NULL), '{}') AS roles
      FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id
      GROUP BY u.id ORDER BY lower(u.username)`);
    return { items: res.rows };
  });

  app.post('/v1/users', { preHandler: pre }, async (req) => {
    const body = createUserSchema.parse(req.body);
    await assertTeam(body.teamCode);
    const id = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(t.users)
        .values({ username: body.username, passwordHash: await hashPassword(body.password), ...teamFields(body) })
        .returning({ id: t.users.id });
      await tx.insert(t.userRoles).values({ userId: u.id, roleCode: body.role });
      await tx.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'user_create', entity: 'user', entityId: u.id, after: { username: body.username, role: body.role, ...teamFields(body) }, ip: req.ip });
      return u.id;
    });
    return { id };
  });

  // Đổi vai trò/tổ/khóa tài khoản: tăng token_version -> thiết bị phải xác thực lại, áp dụng quyền mới khi kết nối
  app.patch('/v1/users/:id', { preHandler: pre }, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = updateUserSchema.parse(req.body);
    if (id === req.scope.userId && (body.role !== 'admin' || !body.active)) throw badRequest('Không thể tự hạ quyền hoặc khóa chính mình');
    await assertTeam(body.teamCode);
    await db.transaction(async (tx) => {
      const [u] = await tx.select().from(t.users).where(eq(t.users.id, id));
      if (!u) throw notFound();
      await tx.update(t.users).set({ ...teamFields(body), active: body.active, tokenVersion: u.tokenVersion + 1, updatedAt: new Date().toISOString() }).where(eq(t.users.id, id));
      await tx.delete(t.userRoles).where(eq(t.userRoles.userId, id));
      await tx.insert(t.userRoles).values({ userId: id, roleCode: body.role });
      if (!body.active) await tx.update(t.sessions).set({ revokedAt: new Date().toISOString() }).where(eq(t.sessions.userId, id));
      await tx.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'user_update', entity: 'user', entityId: id, after: body, ip: req.ip });
    });
    return { ok: true };
  });

  app.post('/v1/users/:id/reset-password', { preHandler: pre }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { password } = z.object({ password: passwordSchema }).parse(req.body);
    const [u] = await db.select().from(t.users).where(eq(t.users.id, id));
    if (!u) throw notFound();
    await db.update(t.users).set({ passwordHash: await hashPassword(password), tokenVersion: u.tokenVersion + 1, passwordChangedAt: new Date().toISOString() }).where(eq(t.users.id, id));
    await db.update(t.sessions).set({ revokedAt: new Date().toISOString() }).where(eq(t.sessions.userId, id));
    await db.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'user_reset_password', entity: 'user', entityId: id, ip: req.ip });
    return { ok: true };
  });

  app.delete('/v1/users/:id', { preHandler: pre }, async (req) => {
    const { id } = idParam.parse(req.params);
    if (id === req.scope.userId) throw badRequest('Không thể xóa chính mình');
    const [u] = await db.select().from(t.users).where(eq(t.users.id, id));
    if (!u) throw notFound();
    try {
      await db.delete(t.users).where(eq(t.users.id, id));
      await db.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'user_delete', entity: 'user', entityId: id, ip: req.ip });
      return { ok: true, deactivated: false };
    } catch (err) {
      // Tài khoản đã có dữ liệu nghiệp vụ (created_by/updated_by) -> khóa thay vì xóa để giữ lịch sử
      if (pgCode(err) !== '23503') throw err;
      await db.update(t.users).set({ active: false, tokenVersion: u.tokenVersion + 1 }).where(eq(t.users.id, id));
      await db.update(t.sessions).set({ revokedAt: new Date().toISOString() }).where(eq(t.sessions.userId, id));
      await db.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'user_deactivate', entity: 'user', entityId: id, ip: req.ip });
      return { ok: true, deactivated: true };
    }
  });

  app.get('/v1/audit-logs', { preHandler: pre }, async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100), before: z.coerce.number().int().optional(), entity: z.string().optional(), entityId: z.string().optional() }).parse(req.query);
    const res = await db.execute(sql`
      SELECT a.id, a.at, a.action, a.entity, a.entity_id AS "entityId", a.device_id AS "deviceId", u.username, a.before, a.after
      FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE (${q.before ?? null}::bigint IS NULL OR a.id < ${q.before ?? null})
        AND (${q.entity ?? null}::text IS NULL OR a.entity = ${q.entity ?? null})
        AND (${q.entityId ?? null}::text IS NULL OR a.entity_id = ${q.entityId ?? null})
      ORDER BY a.id DESC LIMIT ${q.limit}`);
    return { items: res.rows };
  });
}
