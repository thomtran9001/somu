/**
 * API đọc dữ liệu (REST, phân trang) + danh mục. Ghi dữ liệu nghiệp vụ đi qua POST /v1/sync/push
 * (một đường ghi duy nhất, đảm bảo idempotency và kiểm soát xung đột).
 */
import { asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { tables as t, type Database } from '@cs/database';
import { allowedTeams, appSettingsSchema, inScope, type Permission, type SyncEntity } from '@cs/shared';
import { loadSettings, SETTINGS_KEY } from '../lib/settings';
import { authenticate, requirePermission } from '../lib/auth';
import { forbidden, notFound } from '../lib/errors';
import { loaders, toRecord } from '../sync/records';

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  team: z.string().max(20).optional(),
  q: z.string().max(100).optional(),
});

interface Resource {
  path: string;
  entity: SyncEntity;
  table: string;
  dateCol?: string;
  perm: Permission;
  order: string;
  search?: string[];
  /** Bảng không có cột team_code (chỉ tài khoản xem mọi tổ mới có quyền đọc). */
  noTeam?: boolean;
}
const resources: Resource[] = [
  { path: 'workers', entity: 'worker', table: 'workers', perm: 'workers.read', order: 'team_code, pc', search: ['code', 'name_latin', 'name_khmer', 'citizen_id'] },
  { path: 'work-reports', entity: 'work_report', table: 'work_reports', dateCol: 'report_date', perm: 'reports.read', order: 'report_date DESC' },
  { path: 'attendance-sheets', entity: 'attendance_sheet', table: 'attendance_sheets', dateCol: 'work_date', perm: 'reports.read', order: 'work_date DESC, work_type' },
  { path: 'latex-slips', entity: 'latex_slip', table: 'latex_slips', dateCol: 'slip_date', perm: 'reports.read', order: 'slip_date DESC, delivery_code DESC', search: ['delivery_code'] },
  { path: 'generated-notes', entity: 'generated_note', table: 'generated_delivery_notes', dateCol: 'note_date', perm: 'reports.read', order: 'note_date DESC, code DESC', search: ['code'] },
  { path: 'drc-measurements', entity: 'drc_measurement', table: 'drc_measurements', dateCol: 'measure_date', perm: 'drc.read', order: 'measure_date DESC, sample, attempt', search: ['sample', 'note'], noTeam: true },
];

export function dataRoutes(app: FastifyInstance, db: Database) {
  const auth = authenticate(db);

  app.get('/v1/reference', { preHandler: auth }, async () => {
    const [teamsRows, vehicleRows, companyRows] = await Promise.all([
      db.select().from(t.teams).where(eq(t.teams.active, true)).orderBy(asc(t.teams.sortOrder)),
      db.select().from(t.vehicles).where(eq(t.vehicles.active, true)).orderBy(asc(t.vehicles.sortOrder)),
      db.select().from(t.companies),
    ]);
    return { teams: teamsRows, vehicles: vehicleRows, companies: companyRows, settings: await loadSettings(db) };
  });

  // Cấu hình: số phiếu tối đa mỗi tổ / ngày và khung giờ mở form báo công / chốt công (mockup V21)
  app.get('/v1/settings', { preHandler: auth }, async () => loadSettings(db));
  app.put('/v1/settings', { preHandler: [auth, requirePermission('settings.manage')] }, async (req) => {
    const body = appSettingsSchema.parse(req.body);
    const now = new Date().toISOString();
    const before = await loadSettings(db);
    await db
      .insert(t.appSettings)
      .values({ key: SETTINGS_KEY, value: body, updatedAt: now, updatedBy: req.scope.userId })
      .onConflictDoUpdate({ target: t.appSettings.key, set: { value: body, updatedAt: now, updatedBy: req.scope.userId } });
    await db.insert(t.auditLogs).values({ userId: req.scope.userId, action: 'settings_update', entity: 'settings', entityId: SETTINGS_KEY, before, after: body, ip: req.ip });
    return loadSettings(db);
  });

  // Quản lý danh mục mã xe (Admin) — Q14
  app.post('/v1/vehicles', { preHandler: [auth, requirePermission('users.manage')] }, async (req) => {
    const body = z.object({ code: z.string().trim().min(1).max(20), active: z.boolean().default(true) }).parse(req.body);
    await db.insert(t.vehicles).values({ code: body.code, active: body.active, sortOrder: 999 }).onConflictDoUpdate({ target: t.vehicles.code, set: { active: body.active } });
    return { ok: true };
  });

  for (const r of resources) {
    app.get(`/v1/${r.path}`, { preHandler: [auth, requirePermission(r.perm)] }, async (req) => {
      const q = listQuery.parse(req.query);
      const teams = allowedTeams(req.scope);
      if (q.team && teams && !teams.includes(q.team)) throw forbidden();
      if (r.noTeam && teams) throw forbidden();
      const conds = [sql`deleted_at IS NULL`];
      if (teams && !r.noTeam) conds.push(sql`team_code = ANY(${'{' + teams.join(',') + '}'}::text[])`);
      if (q.team && !r.noTeam) conds.push(sql`team_code = ${q.team}`);
      if (r.dateCol && q.from) conds.push(sql`${sql.identifier(r.dateCol)} >= ${q.from}`);
      if (r.dateCol && q.to) conds.push(sql`${sql.identifier(r.dateCol)} <= ${q.to}`);
      if (q.q && r.search) conds.push(sql`(${sql.join(r.search.map((c) => sql`${sql.identifier(c)} ILIKE ${'%' + q.q + '%'}`), sql` OR `)})`);
      const where = sql.join(conds, sql` AND `);
      const [{ total }] = (await db.execute(sql`SELECT count(*)::int AS total FROM ${sql.identifier(r.table)} WHERE ${where}`)).rows as Array<{ total: number }>;
      const ids = (
        await db.execute(sql`SELECT id FROM ${sql.identifier(r.table)} WHERE ${where} ORDER BY ${sql.raw(r.order)} LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`)
      ).rows.map((x) => (x as { id: string }).id);
      const map = await loaders[r.entity](db, ids);
      return { items: ids.map((id) => ({ ...map.get(id)!.data, version: map.get(id)!.meta.version, updatedAt: map.get(id)!.meta.updatedAt })), total, page: q.page, pageSize: q.pageSize };
    });

    app.get(`/v1/${r.path}/:id`, { preHandler: [auth, requirePermission(r.perm)] }, async (req) => {
      const { id } = z.object({ id: z.uuid() }).parse(req.params);
      const l = (await loaders[r.entity](db, [id])).get(id);
      if (!l || l.meta.deletedAt) throw notFound();
      if (!inScope(req.scope, l.teamCode)) throw forbidden();
      return toRecord(r.entity, l);
    });
  }
}
