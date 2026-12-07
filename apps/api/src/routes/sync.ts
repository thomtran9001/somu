import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config';
import { z } from 'zod';
import { tables as t, type Database } from '@cs/database';
import { allowedTeams, pushRequestSchema, resolveConflictSchema, type PushResponse } from '@cs/shared';
import { authenticate } from '../lib/auth';
import { forbidden, notFound } from '../lib/errors';
import { processPull } from '../sync/pull';
import { processPush } from '../sync/push';

export function syncRoutes(app: FastifyInstance, db: Database, config: Pick<Config, 'APP_TIMEZONE'>) {
  const auth = authenticate(db);

  app.post('/v1/sync/push', { preHandler: auth, bodyLimit: 5 * 1024 * 1024 }, async (req): Promise<PushResponse> => {
    const body = pushRequestSchema.parse(req.body);
    await db
      .insert(t.devices)
      .values({ id: body.deviceId, userId: req.scope.userId })
      .onConflictDoUpdate({ target: t.devices.id, set: { userId: req.scope.userId, lastSeenAt: new Date().toISOString() } });
    const results = await processPush({ db, scope: req.scope, deviceId: body.deviceId, ip: req.ip, log: req.log, timeZone: config.APP_TIMEZONE }, body.mutations);
    return { results, serverTime: new Date().toISOString() };
  });

  app.get('/v1/sync/pull', { preHandler: auth }, async (req) => {
    const q = z
      .object({ cursor: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(1000).default(500), deviceId: z.string().optional() })
      .parse(req.query);
    const res = await processPull(db, req.scope, q.cursor, q.limit);
    if (q.deviceId) await db.update(t.devices).set({ lastPullAt: new Date().toISOString(), lastSeenAt: new Date().toISOString() }).where(eq(t.devices.id, q.deviceId));
    return res;
  });

  /** Xung đột đang mở trong phạm vi người dùng (để hiển thị/kiểm tra từ máy khác). */
  app.get('/v1/sync/conflicts', { preHandler: auth }, async (req) => {
    const teams = allowedTeams(req.scope);
    const res = await db.execute(sql`
      SELECT c.id, c.entity, c.entity_id AS "entityId", c.kind, c.status, c.created_at AS "createdAt", c.device_id AS "deviceId",
             u.username, c.local_data AS "localData", c.server_record AS "serverRecord"
      FROM sync_conflicts c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.status = 'open' AND (${teams === null} OR c.user_id = ${req.scope.userId})
      ORDER BY c.created_at DESC LIMIT 200`);
    return { items: res.rows };
  });

  /** Ghi nhận cách giải quyết. Dữ liệu được áp dụng bằng mutation mới (force) từ client khi chọn keep_local. */
  app.post('/v1/sync/conflicts/:id/resolve', { preHandler: auth }, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = resolveConflictSchema.parse(req.body);
    if (!req.scope.permissions.includes('conflicts.resolve')) throw forbidden();
    const [c] = await db.select().from(t.syncConflicts).where(eq(t.syncConflicts.id, id));
    if (!c) throw notFound();
    if (c.userId !== req.scope.userId && allowedTeams(req.scope) !== null) throw forbidden();
    await db
      .update(t.syncConflicts)
      .set({ status: 'resolved', resolution: body.resolution, resolvedBy: req.scope.userId, resolvedAt: new Date().toISOString() })
      .where(and(eq(t.syncConflicts.id, id), eq(t.syncConflicts.status, 'open')));
    await db.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'conflict_resolve', entity: c.entity, entityId: c.entityId, after: body, ip: req.ip });
    return { ok: true };
  });
}
