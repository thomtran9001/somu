/**
 * Schema PostgreSQL (Drizzle ORM). Thiết kế chi tiết: docs/DATABASE.md
 *
 * Quy ước bảng nghiệp vụ đồng bộ:
 *   id uuid (client sinh) · version (optimistic concurrency) · created_at/updated_at · created_by/updated_by
 *   deleted_at (soft delete = tombstone cho đồng bộ)
 */
import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

const tz = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });
const gardenCheck = (col: string) => sql.raw(`${col} IN ('A','B','C','D')`);

const syncColumns = {
  version: integer('version').notNull().default(1),
  createdAt: tz('created_at').notNull().defaultNow(),
  updatedAt: tz('updated_at').notNull().defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: tz('deleted_at'),
};

// =================================================================== Danh mục

export const companies = pgTable('companies', {
  code: varchar('code', { length: 10 }).primaryKey(),
  name: text('name').notNull(),
});

export const teams = pgTable('teams', {
  code: varchar('code', { length: 20 }).primaryKey(),
  name: text('name').notNull(),
  companyCode: varchar('company_code', { length: 10 }).references(() => companies.code),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

export const vehicles = pgTable('vehicles', {
  code: varchar('code', { length: 20 }).primaryKey(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

// =================================================================== Hệ thống / RBAC

export const roles = pgTable('roles', {
  code: varchar('code', { length: 30 }).primaryKey(),
  name: text('name').notNull(),
});

export const permissions = pgTable('permissions', {
  code: varchar('code', { length: 60 }).primaryKey(),
  description: text('description').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleCode: varchar('role_code', { length: 30 }).notNull().references(() => roles.code, { onDelete: 'cascade' }),
    permissionCode: varchar('permission_code', { length: 60 }).notNull().references(() => permissions.code, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.roleCode, t.permissionCode] })],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 60 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    teamCode: varchar('team_code', { length: 20 }).references(() => teams.code),
    /** Phạm vi số phần cây được nhập sản lượng (tài khoản tổ); NULL = không giới hạn. */
    pcFrom: integer('pc_from'),
    pcTo: integer('pc_to'),
    active: boolean('active').notNull().default(true),
    /** Tăng khi đổi mật khẩu/quyền -> vô hiệu access token cũ. */
    tokenVersion: integer('token_version').notNull().default(0),
    lastLoginAt: tz('last_login_at'),
    passwordChangedAt: tz('password_changed_at'),
    createdAt: tz('created_at').notNull().defaultNow(),
    updatedAt: tz('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_username_lower_uq').on(sql`lower(${t.username})`)],
);

export const userRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    roleCode: varchar('role_code', { length: 30 }).notNull().references(() => roles.code),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleCode] })],
);

export const devices = pgTable('devices', {
  id: varchar('id', { length: 100 }).primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text('name'),
  userAgent: text('user_agent'),
  firstSeenAt: tz('first_seen_at').notNull().defaultNow(),
  lastSeenAt: tz('last_seen_at').notNull().defaultNow(),
  lastPushAt: tz('last_push_at'),
  lastPullAt: tz('last_pull_at'),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    deviceId: varchar('device_id', { length: 100 }),
    /** SHA-256 của refresh token (không lưu token gốc). */
    refreshHash: text('refresh_hash').notNull(),
    createdAt: tz('created_at').notNull().defaultNow(),
    lastUsedAt: tz('last_used_at').notNull().defaultNow(),
    expiresAt: tz('expires_at').notNull(),
    revokedAt: tz('revoked_at'),
    ip: text('ip'),
  },
  (t) => [uniqueIndex('sessions_refresh_hash_uq').on(t.refreshHash), index('sessions_user_idx').on(t.userId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: tz('at').notNull().defaultNow(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    deviceId: varchar('device_id', { length: 100 }),
    action: varchar('action', { length: 40 }).notNull(),
    entity: varchar('entity', { length: 40 }),
    entityId: text('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: text('ip'),
  },
  (t) => [index('audit_entity_idx').on(t.entity, t.entityId), index('audit_at_idx').on(t.at)],
);

/** Sổ cái mutation đã xử lý — đảm bảo idempotency khi client retry. */
export const syncOperations = pgTable(
  'sync_operations',
  {
    mutationId: uuid('mutation_id').primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    deviceId: varchar('device_id', { length: 100 }),
    entity: varchar('entity', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    op: varchar('op', { length: 10 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    result: jsonb('result'),
    createdAt: tz('created_at').notNull().defaultNow(),
  },
  (t) => [index('sync_ops_entity_idx').on(t.entity, t.entityId)],
);

/**
 * Nhật ký thay đổi phục vụ PULL. Mỗi lần ghi một aggregate thêm 1 dòng với seq tăng dần.
 * team_codes chứa cả tổ cũ và tổ mới để thiết bị của tổ cũ nhận được tombstone khi bản ghi chuyển tổ.
 */
export const syncChanges = pgTable(
  'sync_changes',
  {
    seq: bigserial('seq', { mode: 'number' }).primaryKey(),
    entity: varchar('entity', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    teamCodes: text('team_codes').array().notNull(),
    changedAt: tz('changed_at').notNull().defaultNow(),
  },
  (t) => [index('sync_changes_entity_idx').on(t.entity, t.entityId), index('sync_changes_teams_gin').using('gin', t.teamCodes)],
);

export const syncConflicts = pgTable(
  'sync_conflicts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entity: varchar('entity', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    kind: varchar('kind', { length: 20 }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    deviceId: varchar('device_id', { length: 100 }),
    mutationId: uuid('mutation_id').notNull(),
    localData: jsonb('local_data'),
    serverRecord: jsonb('server_record'),
    status: varchar('status', { length: 20 }).notNull().default('open'),
    resolution: varchar('resolution', { length: 20 }),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: tz('resolved_at'),
    createdAt: tz('created_at').notNull().defaultNow(),
  },
  (t) => [index('sync_conflicts_status_idx').on(t.status, t.entity)],
);

/** Cấu hình hệ thống dạng key/value (key 'operations': số phiếu/ngày + khung giờ mở form). */
export const appSettings = pgTable('app_settings', {
  key: varchar('key', { length: 60 }).primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: tz('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
});

// =================================================================== Nghiệp vụ

export const workers = pgTable(
  'workers',
  {
    id: uuid('id').primaryKey(),
    companyCode: varchar('company_code', { length: 10 }).references(() => companies.code),
    citizenId: varchar('citizen_id', { length: 20 }).notNull().default(''),
    personnelNumber: varchar('personnel_number', { length: 5 }).notNull().default(''),
    code: varchar('code', { length: 60 }).notNull(),
    teamCode: varchar('team_code', { length: 20 }).notNull().references(() => teams.code),
    pc: integer('pc').notNull(),
    nameKhmer: text('name_khmer').notNull().default(''),
    nameLatin: text('name_latin').notNull().default(''),
    responsibleGroup: text('responsible_group').notNull().default(''),
    /** Chế độ cạo (gộp từ các dòng lô). */
    tappingRegime: varchar('tapping_regime', { length: 60 }).notNull().default(''),
    /** Các dòng lô của số phần cây (mockup V21, sheet MASTER_DATA): vườn, ID lô, tên lô, tuổi cạo, số cây, từ hàng - hàng, chế độ cạo, ghi chú. */
    lots: jsonb('lots').notNull().default(sql`'[]'::jsonb`),
    ...syncColumns,
  },
  (t) => [
    uniqueIndex('workers_code_uq').on(sql`lower(${t.code})`).where(sql`deleted_at IS NULL`),
    uniqueIndex('workers_team_pc_uq').on(t.teamCode, t.pc).where(sql`deleted_at IS NULL`),
    uniqueIndex('workers_personnel_uq').on(t.personnelNumber).where(sql`deleted_at IS NULL AND personnel_number <> ''`),
    check('workers_pc_positive', sql`pc > 0`),
  ],
);

export const workReports = pgTable(
  'work_reports',
  {
    id: uuid('id').primaryKey(),
    teamCode: varchar('team_code', { length: 20 }).notNull().references(() => teams.code),
    reportDate: date('report_date', { mode: 'string' }).notNull(),
    mainGarden: varchar('main_garden', { length: 1 }).notNull(),
    increaseGarden: varchar('increase_garden', { length: 1 }),
    peelGarden: varchar('peel_garden', { length: 1 }),
    stimulantGarden: varchar('stimulant_garden', { length: 1 }),
    totalPc: integer('total_pc').notNull(),
    pcNoWorker: integer('pc_no_worker').notNull(),
    absentPc: integer('absent_pc').notNull().default(0),
    crossPc: integer('cross_pc').notNull().default(0),
    reportedQty: integer('reported_qty').notNull(),
    condition: varchar('condition', { length: 20 }),
    restReason: text('rest_reason').notNull().default(''),
    ...syncColumns,
  },
  (t) => [
    // Số báo công / tổ / ngày giới hạn theo Cấu hình (mặc định 1), kiểm tra trong handler
    index('work_reports_team_date_idx').on(t.teamCode, t.reportDate),
    check('work_reports_main_garden', gardenCheck('main_garden')),
    check('work_reports_counts', sql`absent_pc >= 0 AND cross_pc >= 0 AND total_pc >= 0 AND pc_no_worker >= 0`),
    check('work_reports_valid', sql`absent_pc + pc_no_worker <= total_pc AND reported_qty >= 0`),
    check('work_reports_reported_max', sql`reported_qty <= total_pc`),
    check('work_reports_formula', sql`reported_qty = total_pc - absent_pc - pc_no_worker + cross_pc`),
    check('work_reports_condition', sql`condition IS NULL OR condition IN ('Mưa bão','Ngày lễ','Chủ nhật')`),
  ],
);

export const attendanceSheets = pgTable(
  'attendance_sheets',
  {
    id: uuid('id').primaryKey(),
    /** NULL = phiếu "Tất cả tổ" do Admin chốt (Q13). */
    teamCode: varchar('team_code', { length: 20 }).references(() => teams.code),
    workDate: date('work_date', { mode: 'string' }).notNull(),
    workType: varchar('work_type', { length: 10 }).notNull(),
    garden: varchar('garden', { length: 1 }).notNull(),
    condition: varchar('condition', { length: 20 }),
    note: text('note').notNull().default(''),
    closedAt: tz('closed_at').notNull(),
    ...syncColumns,
  },
  (t) => [
    // Số phiếu / (ngày, tổ, loại công) giới hạn theo Cấu hình (mặc định 1), kiểm tra trong handler
    index('attendance_team_date_type_idx').on(t.workDate, t.workType, t.teamCode),
    index('attendance_date_idx').on(t.workDate),
    check('attendance_work_type', sql`work_type IN ('main','increase','return')`),
    check('attendance_garden', gardenCheck('garden')),
  ],
);

export const attendanceEntries = pgTable(
  'attendance_entries',
  {
    sheetId: uuid('sheet_id').notNull().references(() => attendanceSheets.id, { onDelete: 'cascade' }),
    workerId: uuid('worker_id').notNull().references(() => workers.id),
  },
  (t) => [primaryKey({ columns: [t.sheetId, t.workerId] }), index('attendance_entries_worker_idx').on(t.workerId)],
);

export const latexSlips = pgTable(
  'latex_slips',
  {
    id: uuid('id').primaryKey(),
    slipDate: date('slip_date', { mode: 'string' }).notNull(),
    /** ID phiếu giao nhận: {tổ}-{ddmmyy}-{seq}. Server cấp số chính thức. */
    deliveryCode: varchar('delivery_code', { length: 40 }).notNull(),
    teamCode: varchar('team_code', { length: 20 }).notNull().references(() => teams.code),
    /** NULL = "Không có xe" -> mủ chờ xe. */
    vehicleCode: varchar('vehicle_code', { length: 20 }).references(() => vehicles.code),
    tripNo: integer('trip_no').notNull(),
    latexType: varchar('latex_type', { length: 5 }).notNull(),
    stimulant: boolean('stimulant').notNull().default(true),
    pefc: boolean('pefc').notNull().default(true),
    note: text('note').notNull().default(''),
    ...syncColumns,
  },
  (t) => [
    uniqueIndex('latex_slips_code_uq').on(t.deliveryCode).where(sql`deleted_at IS NULL`),
    index('latex_slips_date_idx').on(t.slipDate),
    index('latex_slips_team_date_idx').on(t.teamCode, t.slipDate),
    index('latex_slips_trip_idx').on(t.slipDate, t.vehicleCode),
    check('latex_slips_type', sql`latex_type IN ('MDC','MD')`),
    check('latex_slips_trip', sql`trip_no >= 1`),
  ],
);

export const latexSlipLines = pgTable(
  'latex_slip_lines',
  {
    id: uuid('id').primaryKey(),
    slipId: uuid('slip_id').notNull().references(() => latexSlips.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    workerId: uuid('worker_id').notNull().references(() => workers.id),
    garden: varchar('garden', { length: 1 }).notNull(),
    weights: numeric('weights', { precision: 10, scale: 2 }).array().notNull(),
    kl100: numeric('kl100', { precision: 12, scale: 2 }).notNull(),
    kl85: numeric('kl85', { precision: 12, scale: 2 }).notNull(),
    basketCount: integer('basket_count').notNull(),
    note: text('note').notNull().default(''),
  },
  (t) => [
    uniqueIndex('latex_lines_slip_worker_garden_uq').on(t.slipId, t.workerId, t.garden),
    index('latex_lines_worker_idx').on(t.workerId),
    check('latex_lines_garden', gardenCheck('garden')),
    check('latex_lines_weights', sql`kl100 >= 0 AND kl85 >= 0 AND basket_count >= 1`),
  ],
);

export const generatedNotes = pgTable(
  'generated_delivery_notes',
  {
    id: uuid('id').primaryKey(),
    /** PS-{tổ}-{ddmmyy}-{seq}. Server cấp số chính thức. */
    code: varchar('code', { length: 40 }).notNull(),
    noteDate: date('note_date', { mode: 'string' }).notNull(),
    vehicleCode: varchar('vehicle_code', { length: 20 }).notNull().references(() => vehicles.code),
    tripNo: integer('trip_no').notNull(),
    teamCode: varchar('team_code', { length: 20 }).notNull().references(() => teams.code),
    ...syncColumns,
  },
  (t) => [
    uniqueIndex('generated_notes_code_uq').on(t.code).where(sql`deleted_at IS NULL`),
    index('generated_notes_date_idx').on(t.noteDate),
    index('generated_notes_trip_idx').on(t.noteDate, t.vehicleCode),
  ],
);

export const generatedNoteLines = pgTable(
  'generated_note_lines',
  {
    id: uuid('id').primaryKey(),
    noteId: uuid('note_id').notNull().references(() => generatedNotes.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    sourceSlipId: uuid('source_slip_id').notNull().references(() => latexSlips.id),
    sourceLineId: uuid('source_line_id').notNull().references(() => latexSlipLines.id),
    workerId: uuid('worker_id').notNull().references(() => workers.id),
    garden: varchar('garden', { length: 1 }).notNull(),
    kl100: numeric('kl100', { precision: 12, scale: 2 }).notNull(),
    kl85: numeric('kl85', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [
    index('gen_lines_note_idx').on(t.noteId),
    index('gen_lines_source_line_idx').on(t.sourceLineId),
    index('gen_lines_source_slip_idx').on(t.sourceSlipId),
    check('gen_lines_garden', gardenCheck('garden')),
    check('gen_lines_kg', sql`kl100 > 0 AND kl85 >= 0`),
  ],
);

export const drcMeasurements = pgTable(
  'drc_measurements',
  {
    id: uuid('id').primaryKey(),
    measureDate: date('measure_date', { mode: 'string' }).notNull(),
    /** Mã mẫu = mã tổ */
    sample: varchar('sample', { length: 20 }).notNull().references(() => teams.code),
    /** slip = phiếu sổ mủ có xe; note = phiếu phát sinh */
    deliveryKind: varchar('delivery_kind', { length: 10 }).notNull(),
    deliveryId: uuid('delivery_id').notNull(),
    location: varchar('location', { length: 20 }).notNull(),
    latexType: varchar('latex_type', { length: 5 }).notNull(),
    method: varchar('method', { length: 20 }).notNull(),
    m1: numeric('m1', { precision: 14, scale: 4 }).notNull(),
    m2: numeric('m2', { precision: 14, scale: 4 }).notNull(),
    percent: numeric('percent', { precision: 12, scale: 6 }).notNull(),
    note: text('note').notNull().default(''),
    attempt: integer('attempt').notNull(),
    ...syncColumns,
  },
  (t) => [
    index('drc_date_idx').on(t.measureDate),
    index('drc_delivery_idx').on(t.deliveryId),
    check('drc_kind', sql`delivery_kind IN ('slip','note')`),
    check('drc_location', sql`location IN ('Vườn cây','Trạm cân')`),
    check('drc_latex', sql`latex_type IN ('MDC','MD')`),
    check('drc_method', sql`method IN ('Test nhanh','Sấy mẫu')`),
    check('drc_values', sql`m1 > 0 AND m2 >= 0 AND percent >= 0 AND percent <= 100 AND attempt >= 1`),
  ],
);
