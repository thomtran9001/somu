/**
 * Seed dữ liệu danh mục + tài khoản + nhân công ban đầu.
 *   SEED_ADMIN_PASSWORD   (bắt buộc) mật khẩu tài khoản admin
 *   SEED_DEMO_ACCOUNTS=1  tạo thêm tài khoản demo (môi trường dev/test), giống mockup V21:
 *                           to1..to10, br1..br6  = Tổ trưởng, phạm vi PC 1–30
 *                           to1nt..to10nt, br1nt..br6nt = Nhóm trưởng, PC 31 trở đi
 *                           khdt = Phòng KHĐT · DRC
 *   SEED_TEAM_PASSWORD    mật khẩu cho các tài khoản demo (mặc định = SEED_ADMIN_PASSWORD)
 *   SEED_WORKERS=1        nạp danh mục số phần cây mẫu của Tổ 1 (76 số phần cây, sheet MASTER_DATA trong mockup)
 *                         — chỉ khi bảng workers đang trống
 * Chạy lại nhiều lần an toàn (idempotent).
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { COMPANIES, DEFAULT_TEAMS, DEFAULT_VEHICLES, pcCode, PERMISSIONS, ROLES } from '@cs/shared';
import { createDb, createPool, hashPassword, SYNC_WRITE_LOCK } from '../index';
import * as t from '../schema';
import seedPlots from './plots.json' with { type: 'json' };

export async function seed(url: string, opts: { adminPassword: string; demoAccounts?: boolean; teamPassword?: string; workers?: boolean; log?: (m: string) => void }) {
  const log = opts.log ?? console.log;
  const pool = createPool(url, 2);
  const db = createDb(pool);
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${SYNC_WRITE_LOCK})`);
      await tx.insert(t.companies).values(COMPANIES.map((c) => ({ code: c.code, name: c.name }))).onConflictDoNothing();
      await tx.insert(t.teams).values(DEFAULT_TEAMS.map((code, i) => ({ code, name: 'Tổ ' + code, companyCode: code.startsWith('BR') ? 'BR' : 'TN', sortOrder: i }))).onConflictDoNothing();
      await tx.insert(t.vehicles).values(DEFAULT_VEHICLES.map((code, i) => ({ code, sortOrder: i }))).onConflictDoNothing();
      await tx.insert(t.permissions).values(Object.entries(PERMISSIONS).map(([code, description]) => ({ code, description }))).onConflictDoUpdate({ target: t.permissions.code, set: { description: sql`excluded.description` } });
      for (const [code, role] of Object.entries(ROLES)) {
        await tx.insert(t.roles).values({ code, name: role.name }).onConflictDoNothing();
        await tx.delete(t.rolePermissions).where(sql`role_code = ${code}`);
        await tx.insert(t.rolePermissions).values(role.permissions.map((p) => ({ roleCode: code, permissionCode: p })));
      }

      const ensureUser = async (username: string, password: string, role: 'admin' | 'team' | 'group' | 'station', teamCode: string | null, pcFrom: number | null = null, pcTo: number | null = null) => {
        const existing = await tx.execute(sql`SELECT id FROM users WHERE lower(username) = lower(${username})`);
        if (existing.rows.length) return;
        const id = randomUUID();
        await tx.insert(t.users).values({ id, username, passwordHash: await hashPassword(password), teamCode, pcFrom, pcTo });
        await tx.insert(t.userRoles).values({ userId: id, roleCode: role });
        log(`  + tài khoản ${username} (${role}${teamCode ? ' · tổ ' + teamCode : ''})`);
      };
      await ensureUser('admin', opts.adminPassword, 'admin', null);
      if (opts.demoAccounts) {
        const pw = opts.teamPassword || opts.adminPassword;
        for (const code of DEFAULT_TEAMS) {
          const base = code.startsWith('BR') ? code.toLowerCase() : 'to' + code;
          await ensureUser(base, pw, 'team', code, 1, 30);
          await ensureUser(base + 'nt', pw, 'group', code, 31, null);
        }
        await ensureUser('khdt', pw, 'station', null);
      }

      if (opts.workers) {
        const count = await tx.execute(sql`SELECT count(*)::int AS n FROM workers`);
        if ((count.rows[0] as { n: number }).n === 0) {
          const list = seedPlots as Array<{ teamCode: string; pc: number; lots: Array<Record<string, unknown>> }>;
          const rows = list.map((p) => ({
            id: randomUUID(),
            code: pcCode(p.teamCode, p.pc),
            teamCode: p.teamCode,
            pc: p.pc,
            companyCode: p.teamCode.startsWith('BR') ? 'BR' : 'TN',
            tappingRegime: '',
            lots: p.lots.map((l) => ({ id: randomUUID(), ...l })),
          }));
          await tx.insert(t.workers).values(rows);
          await tx.insert(t.syncChanges).values(rows.map((w) => ({ entity: 'worker', entityId: w.id, teamCodes: [w.teamCode] })));
          log(`  + ${rows.length} số phần cây (Tổ 1)`);
        }
      }
    });
    log('✔ Seed hoàn tất');
  } finally {
    await pool.end();
  }
}
