/**
 * Test offline/đồng bộ end-to-end: SyncEngine + IndexedDB (fake-indexeddb) + API Fastify thật + PostgreSQL thật.
 * Mỗi "thiết bị" là một LocalDb riêng. Mất mạng / mất response / lỗi 500 được mô phỏng ở transport.
 */
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeWeightLine, type PullResponse, type PushRequest, type PushResponse } from '@cs/shared';
import { login, setupTestApp } from '../../../apps/api/test/helpers';
import { DexieSyncStore, LocalDb, LocalRepo, NetworkError, ServerError, SyncEngine, type SyncTransport } from '../src';

let ctx: Awaited<ReturnType<typeof setupTestApp>>;
type App = typeof ctx.app;

class InjectTransport implements SyncTransport {
  online = true;
  /** 'lost-response': server xử lý xong nhưng client không nhận được phản hồi. */
  fault: null | 'lost-response' | 'server-500' = null;
  pushes = 0;
  constructor(private app: App, private token: string) {}
  async ping() {
    return this.online;
  }
  async push(req: PushRequest): Promise<PushResponse> {
    if (!this.online) throw new NetworkError('offline');
    if (this.fault === 'server-500') {
      this.fault = null;
      throw new ServerError('500');
    }
    this.pushes++;
    const res = await this.app.inject({ method: 'POST', url: '/v1/sync/push', headers: { authorization: 'Bearer ' + this.token }, payload: req });
    if (this.fault === 'lost-response') {
      this.fault = null;
      throw new NetworkError('mất kết nối trước khi nhận phản hồi');
    }
    return res.json();
  }
  async pull(cursor: string, limit: number): Promise<PullResponse> {
    if (!this.online) throw new NetworkError('offline');
    const res = await this.app.inject({ url: `/v1/sync/pull?cursor=${cursor}&limit=${limit}`, headers: { authorization: 'Bearer ' + this.token } });
    return res.json();
  }
}

interface Device {
  db: LocalDb;
  repo: LocalRepo;
  engine: SyncEngine;
  transport: InjectTransport;
}
async function device(user: string, password: string, dbName = 'dev-' + randomUUID()): Promise<Device> {
  const s = await login(ctx.app, user, password, dbName);
  const db = new LocalDb(dbName);
  await db.open();
  const transport = new InjectTransport(ctx.app, s.token);
  const engine = new SyncEngine({ store: new DexieSyncStore(db), transport, deviceId: dbName, intervalMs: 0, random: () => 0 });
  const repo = new LocalRepo(db);
  return { db, repo, engine, transport };
}
const adminCount = async (sql: string) => Number((await ctx.pool.query(sql)).rows[0].n);

let team1Workers: string[] = [];

beforeAll(async () => {
  ctx = await setupTestApp('caosu_test_sync_' + process.pid);
  const res = await ctx.pool.query(`SELECT id FROM workers WHERE team_code='1' AND deleted_at IS NULL ORDER BY pc`);
  team1Workers = res.rows.map((r) => r.id);
}, 120_000);
afterAll(async () => ctx?.teardown());

function slip(date: string, workerId: string, weights: number[], vehicleCode: string | null = null, code = `1-${date.slice(8, 10)}${date.slice(5, 7)}${date.slice(2, 4)}-001`) {
  const w = computeWeightLine(weights);
  return {
    id: randomUUID(),
    slipDate: date,
    deliveryCode: code,
    teamCode: '1',
    vehicleCode,
    tripNo: 1,
    latexType: 'MDC',
    stimulant: true,
    pefc: true,
    note: '',
    lines: [{ id: randomUUID(), workerId, garden: 'A', weights: w.weights, kl100: w.kl100, kl85: w.kl85, basketCount: w.basketCount, note: '' }],
  };
}
function report(date: string, over: Record<string, unknown> = {}) {
  return { id: randomUUID(), teamCode: '1', reportDate: date, mainGarden: 'A', increaseGarden: null, peelGarden: null, stimulantGarden: null, totalPc: 62, pcNoWorker: 1, absentPc: 0, crossPc: 0, reportedQty: 61, condition: null, restReason: '', ...over };
}

describe('Offline-first', () => {
  it('mất mạng trước khi nhập: nhập nhiều bản ghi, tắt/mở lại app vẫn còn, có mạng thì tự đồng bộ không trùng', async () => {
    const dbName = 'dev-offline-' + randomUUID();
    const d = await device('to1', 'Team@12345', dbName);
    d.transport.online = false;
    const slips = Array.from({ length: 25 }, (_, i) => slip('2026-11-10', team1Workers[i % 10], [10 + i, 20], null, `1-101126-${String(i + 1).padStart(3, '0')}`));
    for (const s of slips) await d.repo.save('latex_slip', s);
    await d.engine.sync();
    expect(d.engine.getState().reachable).toBe(false);
    expect((await d.db.outbox.count())).toBe(25);
    expect((await d.db.latex_slip.get(slips[0].id))!._status).toBe('local_only');

    // "Tắt app / khởi động lại máy": đóng DB và mở lại bằng instance mới
    d.db.close();
    const reopened = new LocalDb(dbName);
    await reopened.open();
    expect(await reopened.latex_slip.count()).toBe(25);
    expect(await reopened.outbox.count()).toBe(25);

    const engine2 = new SyncEngine({ store: new DexieSyncStore(reopened), transport: d.transport, deviceId: dbName, intervalMs: 0, random: () => 0 });
    d.transport.online = true;
    await engine2.sync();
    expect(await reopened.outbox.count()).toBe(0);
    const rows = await reopened.latex_slip.toArray();
    expect(rows.every((r) => r._status === 'synced' && r._version === 1)).toBe(true);
    expect(await adminCount(`SELECT count(*) n FROM latex_slips WHERE slip_date='2026-11-10' AND deleted_at IS NULL`)).toBe(25);
    // Đồng bộ lại lần nữa không tạo bản ghi trùng
    await engine2.sync();
    expect(await adminCount(`SELECT count(*) n FROM latex_slips WHERE slip_date='2026-11-10'`)).toBe(25);
  });

  it('server đã lưu nhưng client mất kết nối trước khi nhận response -> retry không tạo trùng', async () => {
    const d = await device('to1', 'Team@12345');
    const s = slip('2026-11-11', team1Workers[0], [33]);
    await d.repo.save('latex_slip', s);
    d.transport.fault = 'lost-response';
    await d.engine.sync();
    expect((await d.db.outbox.toArray())[0].status).toBe('pending');
    expect((await d.db.outbox.toArray())[0].attempts).toBe(1);
    expect(await adminCount(`SELECT count(*) n FROM latex_slips WHERE id='${s.id}'`)).toBe(1);
    // Hết backoff -> gửi lại cùng mutationId
    await d.db.outbox.toCollection().modify({ nextAttemptAt: 0 });
    await d.engine.sync();
    expect(await d.db.outbox.count()).toBe(0);
    expect((await d.db.latex_slip.get(s.id))!._status).toBe('synced');
    expect(await adminCount(`SELECT count(*) n FROM latex_slips WHERE id='${s.id}'`)).toBe(1);
    expect(await adminCount(`SELECT count(*) n FROM sync_operations WHERE entity_id='${s.id}'`)).toBe(1);
  });

  it('tắt app khi đang đồng bộ (mục kẹt ở syncing) -> mở lại tự phục hồi', async () => {
    const dbName = 'dev-crash-' + randomUUID();
    const d = await device('to1', 'Team@12345', dbName);
    const r = report('2026-11-12');
    await d.repo.save('work_report', r);
    const store = new DexieSyncStore(d.db);
    await store.markSyncing(await store.getReadyOutbox(10, Date.now())); // app bị kill ngay sau bước này
    expect((await d.db.work_report.get(r.id))!._status).toBe('syncing');
    const engine2 = new SyncEngine({ store, transport: d.transport, deviceId: dbName, intervalMs: 0 });
    await engine2.start();
    await engine2.sync();
    engine2.stop();
    expect((await d.db.work_report.get(r.id))!._status).toBe('synced');
  });

  it('API lỗi 500 -> giữ dữ liệu, retry thành công', async () => {
    const d = await device('to1', 'Team@12345');
    const r = report('2026-11-13');
    await d.repo.save('work_report', r);
    d.transport.fault = 'server-500';
    await d.engine.sync();
    expect(await d.db.outbox.count()).toBe(1);
    expect(d.engine.getState().lastError).toBeTruthy();
    await d.db.outbox.toCollection().modify({ nextAttemptAt: 0 });
    await d.engine.sync();
    expect(await d.db.outbox.count()).toBe(0);
  });

  it('sửa nhiều lần khi offline được gộp thành 1 mutation; xóa bản ghi chưa đồng bộ không gửi gì', async () => {
    const d = await device('to1', 'Team@12345');
    d.transport.online = false;
    const r = report('2026-11-14');
    await d.repo.save('work_report', r);
    await d.repo.save('work_report', { ...r, restReason: 'lần 2' });
    await d.repo.save('work_report', { ...r, restReason: 'lần 3' });
    expect(await d.db.outbox.count()).toBe(1);
    const tmp = report('2026-11-15');
    await d.repo.save('work_report', tmp);
    await d.repo.remove('work_report', tmp.id);
    expect(await d.db.outbox.count()).toBe(1);
    d.transport.online = true;
    await d.engine.sync();
    const server = await ctx.pool.query(`SELECT rest_reason FROM work_reports WHERE id=$1`, [r.id]);
    expect(server.rows[0].rest_reason).toBe('lần 3');
    expect(await adminCount(`SELECT count(*) n FROM work_reports WHERE id='${tmp.id}'`)).toBe(0);
  });

  it('sửa bản ghi đang được gửi: mutation sau tự rebase version, không tự xung đột với chính mình', async () => {
    const d = await device('to1', 'Team@12345');
    const r = report('2026-11-16');
    await d.repo.save('work_report', r);
    const store = new DexieSyncStore(d.db);
    const first = await store.getReadyOutbox(10, Date.now());
    await store.markSyncing(first); // đang gửi
    await d.repo.save('work_report', { ...r, restReason: 'sửa khi đang gửi' });
    expect(await d.db.outbox.count()).toBe(2);
    await store.resetSyncing();
    await d.engine.sync();
    expect(await d.db.outbox.count()).toBe(0);
    const row = await d.db.work_report.get(r.id);
    expect(row!._version).toBe(2);
    expect(row!.restReason).toBe('sửa khi đang gửi');
  });
});

describe('Xung đột nhiều thiết bị', () => {
  it('A sửa offline, B sửa trên server -> conflict; không ghi đè; "Dùng bản của tôi" áp dụng có kiểm soát', async () => {
    const a = await device('to1', 'Team@12345');
    const b = await device('admin', 'Admin@12345');
    const r = report('2026-11-20');
    await a.repo.save('work_report', r);
    await a.engine.sync();
    await b.engine.sync();
    expect((await b.db.work_report.get(r.id))!._version).toBe(1);

    a.transport.online = false;
    await a.repo.save('work_report', { ...r, restReason: 'A offline' });
    await b.repo.save('work_report', { ...r, restReason: 'B online' });
    await b.engine.sync();

    a.transport.online = true;
    await a.engine.sync();
    const row = await a.db.work_report.get(r.id);
    expect(row!._status).toBe('conflict');
    expect(row!.restReason).toBe('A offline'); // dữ liệu cục bộ vẫn giữ
    const [c] = await a.db.conflicts.toArray();
    expect(c.kind).toBe('version');
    expect((c.serverRecord!.data as { restReason: string }).restReason).toBe('B online');
    expect((await ctx.pool.query(`SELECT rest_reason FROM work_reports WHERE id=$1`, [r.id])).rows[0].rest_reason).toBe('B online');

    await a.repo.resolveConflict(c.id, 'keep_local');
    await a.engine.sync();
    expect((await a.db.work_report.get(r.id))!._status).toBe('synced');
    expect((await ctx.pool.query(`SELECT rest_reason, version FROM work_reports WHERE id=$1`, [r.id])).rows[0]).toEqual({ rest_reason: 'A offline', version: 3 });
    await b.engine.sync();
    expect((await b.db.work_report.get(r.id))!.restReason).toBe('A offline');
  });

  it('"Giữ bản server" bỏ thay đổi cục bộ', async () => {
    const a = await device('to1', 'Team@12345');
    const b = await device('admin', 'Admin@12345');
    const r = report('2026-11-21');
    await a.repo.save('work_report', r);
    await a.engine.sync();
    await b.engine.sync();
    a.transport.online = false;
    await a.repo.save('work_report', { ...r, absentPc: 5, reportedQty: 56 });
    await b.repo.save('work_report', { ...r, absentPc: 2, reportedQty: 59 });
    await b.engine.sync();
    a.transport.online = true;
    await a.engine.sync();
    const [c] = await a.db.conflicts.toArray();
    await a.repo.resolveConflict(c.id, 'keep_server');
    expect((await a.db.work_report.get(r.id))!.absentPc).toBe(2);
    expect(await a.db.outbox.count()).toBe(0);
  });

  it('hai thiết bị cùng tạo báo công một ngày -> duplicate_key, "Dùng bản của tôi" ghi lên bản ghi server', async () => {
    const a = await device('to1', 'Team@12345');
    const b = await device('admin', 'Admin@12345');
    await b.repo.save('work_report', report('2026-11-22', { restReason: 'B' }));
    await b.engine.sync();
    const mine = report('2026-11-22', { restReason: 'A' });
    await a.repo.save('work_report', mine);
    await a.engine.sync();
    const [c] = await a.db.conflicts.toArray();
    expect(c.kind).toBe('duplicate_key');
    await a.repo.resolveConflict(c.id, 'keep_local');
    await a.engine.sync();
    const rows = (await ctx.pool.query(`SELECT id, rest_reason FROM work_reports WHERE report_date='2026-11-22' AND deleted_at IS NULL`)).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].rest_reason).toBe('A');
    expect(await a.db.work_report.get(mine.id)).toBeUndefined();
    expect((await a.db.work_report.get(rows[0].id))!._status).toBe('synced');
  });

  it('hai thiết bị offline đề xuất cùng ID phiếu -> server cấp lại, thiết bị nhận mã chính thức', async () => {
    const a = await device('to1', 'Team@12345');
    const b = await device('admin', 'Admin@12345');
    const sa = slip('2026-11-23', team1Workers[0], [10], 'CT01');
    const sb = slip('2026-11-23', team1Workers[1], [20], 'CT01');
    await a.repo.save('latex_slip', sa);
    await b.repo.save('latex_slip', sb);
    await a.engine.sync();
    await b.engine.sync();
    const ra = await a.db.latex_slip.get(sa.id);
    const rb = await b.db.latex_slip.get(sb.id);
    expect(ra!.deliveryCode).toBe('T01-231126-001');
    expect(rb!.deliveryCode).toBe('T01-231126-002');
    expect(rb!.tripNo).toBe(2);
  });

  it('phân bổ vượt KL do thiết bị khác đã ghép -> failed, bỏ thay đổi thì xóa phiếu cục bộ', async () => {
    const a = await device('to1', 'Team@12345');
    const b = await device('admin', 'Admin@12345');
    const s = slip('2026-11-24', team1Workers[2], [50]);
    await a.repo.save('latex_slip', s);
    await a.engine.sync();
    await b.engine.sync();
    const note = (dev: string) => ({ id: randomUUID(), code: 'PS-1-241126-001', noteDate: '2026-11-24', vehicleCode: 'CT01', tripNo: 1, teamCode: '1', lines: [{ id: randomUUID(), sourceSlipId: s.id, sourceLineId: s.lines[0].id, workerId: team1Workers[2], garden: 'A', kl100: 40, kl85: 34, _dev: dev }].map(({ _dev, ...l }) => l) });
    a.transport.online = false;
    const na = note('a');
    await a.repo.save('generated_note', na);
    await b.repo.save('generated_note', note('b'));
    await b.engine.sync();
    a.transport.online = true;
    await a.engine.sync();
    const row = await a.db.generated_note.get(na.id);
    expect(row!._status).toBe('failed');
    expect(row!._error).toMatch(/vượt quá/);
    await a.repo.discardFailed('generated_note', na.id);
    expect(await a.db.generated_note.get(na.id)).toBeUndefined();
    expect(await a.db.outbox.count()).toBe(0);
  });
});

describe('Phân quyền & phạm vi', () => {
  it('đổi tổ của tài khoản -> thiết bị tự làm mới dữ liệu theo quyền mới khi kết nối lại', async () => {
    const created = await ctx.app.inject({ method: 'POST', url: '/v1/users', headers: { authorization: 'Bearer ' + (await login(ctx.app, 'admin', 'Admin@12345')).token }, payload: { username: 'scope_user', password: 'Scope@12345', role: 'team', teamCode: '1' } });
    const d = await device('scope_user', 'Scope@12345');
    await d.engine.sync();
    expect(await d.db.worker.count()).toBeGreaterThan(50);
    const admin = await login(ctx.app, 'admin', 'Admin@12345');
    await ctx.app.inject({ method: 'PATCH', url: '/v1/users/' + created.json().id, headers: { authorization: 'Bearer ' + admin.token }, payload: { role: 'team', teamCode: '9', active: true } });
    // Thiết bị đăng nhập lại (token cũ bị vô hiệu) rồi đồng bộ
    const s2 = await login(ctx.app, 'scope_user', 'Scope@12345');
    (d.transport as unknown as { token: string }).token = s2.token;
    let reset = false;
    const engine = new SyncEngine({ store: new DexieSyncStore(d.db), transport: d.transport, deviceId: 'x-device', intervalMs: 0, onScopeReset: () => (reset = true) });
    await engine.sync();
    expect(reset).toBe(true);
    expect(await d.db.worker.count()).toBe(0);
  });

  it('tombstone từ server xóa bản ghi cục bộ', async () => {
    const a = await device('to1', 'Team@12345');
    const b = await device('to1', 'Team@12345');
    const r = report('2026-11-25');
    await a.repo.save('work_report', r);
    await a.engine.sync();
    await b.engine.sync();
    expect(await b.db.work_report.get(r.id)).toBeTruthy();
    await a.repo.remove('work_report', r.id);
    await a.engine.sync();
    await b.engine.sync();
    expect(await b.db.work_report.get(r.id)).toBeUndefined();
  });
});
