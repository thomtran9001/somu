import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, mutation, pullAll, push, setupTestApp, slipLine, slipPayload } from './helpers';

let ctx: Awaited<ReturnType<typeof setupTestApp>>;
let admin: Awaited<ReturnType<typeof login>>;
let to1: Awaited<ReturnType<typeof login>>;
let to2: Awaited<ReturnType<typeof login>>;
let team1Workers: Array<{ id: string; data: any }>;

beforeAll(async () => {
  ctx = await setupTestApp();
  admin = await login(ctx.app, 'admin', 'Admin@12345');
  to1 = await login(ctx.app, 'to1', 'Team@12345');
  to2 = await login(ctx.app, 'to2', 'Team@12345');
  const pulled = await pullAll(ctx.app, to1);
  team1Workers = pulled.changes.filter((c) => c.entity === 'worker' && c.data?.teamCode === '1');
}, 120_000);
afterAll(async () => ctx?.teardown());

describe('health & setup', () => {
  it('health ok, đã có admin nên không cần setup', async () => {
    expect((await ctx.app.inject('/v1/health')).json().ok).toBe(true);
    expect((await ctx.app.inject('/v1/setup/status')).json().needsAdmin).toBe(false);
    const res = await ctx.app.inject({ method: 'POST', url: '/v1/setup/admin', payload: { username: 'x', password: '12345678', deviceId: 'dev-setup-1' } });
    expect(res.statusCode).toBe(409);
  });
});

describe('auth', () => {
  it('sai mật khẩu -> 401, không tiết lộ tài khoản', async () => {
    const r1 = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: 'admin', password: 'sai', deviceId: 'dev-xxxxxxxx' } });
    const r2 = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: 'khongco', password: 'sai', deviceId: 'dev-xxxxxxxx' } });
    expect(r1.statusCode).toBe(401);
    expect(r2.statusCode).toBe(401);
    expect(r1.json().message).toBe(r2.json().message);
  });

  it('refresh token xoay vòng: token cũ hết hiệu lực', async () => {
    const s = await login(ctx.app, 'to3', 'Team@12345');
    const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: s.refresh, deviceId: s.deviceId } });
    expect(r.statusCode).toBe(200);
    const again = await ctx.app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: s.refresh, deviceId: s.deviceId } });
    expect(again.statusCode).toBe(401);
  });

  it('không có token -> 401; tài khoản tổ không quản lý được người dùng', async () => {
    expect((await ctx.app.inject('/v1/sync/pull')).statusCode).toBe(401);
    const r = await ctx.app.inject({ url: '/v1/users', headers: { authorization: 'Bearer ' + to1.token } });
    expect(r.statusCode).toBe(403);
  });

  it('đổi quyền người dùng -> token cũ bị vô hiệu ngay', async () => {
    const created = await ctx.app.inject({ method: 'POST', url: '/v1/users', headers: { authorization: 'Bearer ' + admin.token }, payload: { username: 'tmpuser', password: 'Tmp@12345', role: 'team', teamCode: '5' } });
    expect(created.statusCode).toBe(200);
    const s = await login(ctx.app, 'tmpuser', 'Tmp@12345');
    expect((await ctx.app.inject({ url: '/v1/auth/me', headers: { authorization: 'Bearer ' + s.token } })).json().user.teamCode).toBe('5');
    await ctx.app.inject({ method: 'PATCH', url: '/v1/users/' + created.json().id, headers: { authorization: 'Bearer ' + admin.token }, payload: { role: 'team', teamCode: '6', active: true } });
    expect((await ctx.app.inject({ url: '/v1/auth/me', headers: { authorization: 'Bearer ' + s.token } })).statusCode).toBe(401);
    // refresh vẫn được (phiên còn hiệu lực) và nhận quyền mới
    const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: s.refresh, deviceId: s.deviceId } });
    expect(r.json().user.teamCode).toBe('6');
  });
});

describe('sync: nhân công', () => {
  it('tài khoản tổ chỉ thấy số phần cây tổ mình (seed MASTER_DATA: 76 PC, 79 dòng lô)', async () => {
    expect(team1Workers.length).toBe(76);
    expect(team1Workers.reduce((n, w) => n + w.data.lots.length, 0)).toBe(79);
    expect(team1Workers.find((w) => w.data.pc === 12).data.lots.map((l: any) => l.lotId)).toEqual(['5.16TS.N1.14.002', '5.16TS.N1.13.001']);
    const p2 = await pullAll(ctx.app, to2);
    expect(p2.changes.filter((c) => c.entity === 'worker').length).toBe(0);
  });

  it('Admin tạo nhân công; mutation trùng (retry) không tạo bản ghi trùng', async () => {
    const w = { id: randomUUID(), companyCode: 'TN', citizenId: '123456789', personnelNumber: '04567', code: 'TN-123456789-04567', teamCode: '2', pc: 1, nameKhmer: 'ក', nameLatin: 'Test Worker', responsibleGroup: 'A', tappingRegime: 'D3' };
    const m = mutation('worker', w);
    const [r1] = await push(ctx.app, admin, [m]);
    expect(r1.status).toBe('applied');
    expect(r1.record.version).toBe(1);
    // Mô phỏng mất response: gửi lại đúng mutation đó
    const [r2] = await push(ctx.app, admin, [m]);
    expect(r2.status).toBe('applied');
    expect(r2.duplicate).toBe(true);
    const list = await ctx.app.inject({ url: '/v1/workers?team=2', headers: { authorization: 'Bearer ' + admin.token } });
    expect(list.json().total).toBe(1);
    // Tổ 2 nhận được qua pull
    const p2 = await pullAll(ctx.app, to2);
    expect(p2.changes.some((c) => c.id === w.id)).toBe(true);
  });

  it('gửi trùng song song cùng lúc vẫn chỉ áp dụng 1 lần', async () => {
    const w = { id: randomUUID(), companyCode: null, citizenId: '', personnelNumber: '', code: 'PAR-1', teamCode: '3', pc: 7, nameKhmer: '', nameLatin: 'Parallel', responsibleGroup: '', tappingRegime: 'D3' };
    const m = mutation('worker', w);
    const results = await Promise.all([push(ctx.app, admin, [m]), push(ctx.app, admin, [m]), push(ctx.app, admin, [m])]);
    expect(results.flat().every((r) => r.status === 'applied')).toBe(true);
    expect(results.flat().filter((r) => !r.duplicate).length).toBe(1);
  });

  it('tài khoản tổ không được tạo nhân công; trùng số PC trong tổ bị từ chối', async () => {
    const w = { id: randomUUID(), companyCode: null, citizenId: '', personnelNumber: '', code: 'X-1', teamCode: '1', pc: 99, nameKhmer: '', nameLatin: 'X', responsibleGroup: '', tappingRegime: 'D3' };
    expect((await push(ctx.app, to1, [mutation('worker', w)]))[0].status).toBe('rejected');
    const dup = { ...w, id: randomUUID(), code: 'X-2', pc: 3 };
    const [r] = await push(ctx.app, admin, [mutation('worker', dup)]);
    expect(r.status).toBe('rejected');
    expect(r.message).toMatch(/phần cây/);
  });

  it('chuyển nhân công sang tổ khác -> thiết bị tổ cũ nhận tombstone', async () => {
    const before = await pullAll(ctx.app, to2);
    const w = { id: randomUUID(), companyCode: null, citizenId: '', personnelNumber: '', code: 'MOVE-1', teamCode: '2', pc: 50, nameKhmer: '', nameLatin: 'Mover', responsibleGroup: '', tappingRegime: 'D3' };
    const [c] = await push(ctx.app, admin, [mutation('worker', w)]);
    await push(ctx.app, admin, [mutation('worker', { ...w, teamCode: '4' }, c.record.version)]);
    const after = await pullAll(ctx.app, to2, before.cursor);
    const rec = after.changes.find((x) => x.id === w.id);
    expect(rec.data).toBeNull();
  });
});

describe('sync: báo công & xung đột', () => {
  const report = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(), teamCode: '1', reportDate: '2026-12-01', mainGarden: 'A', increaseGarden: 'B', peelGarden: null, stimulantGarden: null,
    totalPc: 62, pcNoWorker: 1, absentPc: 2, crossPc: 1, reportedQty: 60, condition: null, restReason: '', ...over,
  });

  it('công thức SL báo công được kiểm tra ở server', async () => {
    const [bad] = await push(ctx.app, to1, [mutation('work_report', report({ reportedQty: 61, reportDate: '2026-11-01' }))]);
    expect(bad.status).toBe('rejected');
    const [bad2] = await push(ctx.app, to1, [mutation('work_report', report({ absentPc: 62, reportedQty: -1, reportDate: '2026-11-02' }))]);
    expect(bad2.status).toBe('rejected');
  });

  it('tài khoản tổ không ghi được dữ liệu tổ khác', async () => {
    const [r] = await push(ctx.app, to2, [mutation('work_report', report({ reportDate: '2026-11-05' }))]);
    expect(r.status).toBe('rejected');
  });

  it('xung đột version: A sửa offline, B đã sửa trên server -> conflict, không ghi đè; force mới ghi', async () => {
    const r0 = report({ reportDate: '2026-12-02' });
    const [created] = await push(ctx.app, to1, [mutation('work_report', r0)]);
    expect(created.status).toBe('applied');
    // B sửa (version 1 -> 2)
    const [b] = await push(ctx.app, admin, [mutation('work_report', { ...r0, restReason: 'B sửa' }, 1)]);
    expect(b.record.version).toBe(2);
    // A gửi bản sửa dựa trên version 1
    const [a] = await push(ctx.app, to1, [mutation('work_report', { ...r0, restReason: 'A sửa offline' }, 1)]);
    expect(a.status).toBe('conflict');
    expect(a.conflictKind).toBe('version');
    expect(a.record.data.restReason).toBe('B sửa');
    // Người có quyền chọn "Dùng bản của tôi"
    const [f] = await push(ctx.app, to1, [mutation('work_report', { ...r0, restReason: 'A sửa offline' }, a.record.version, { force: true })]);
    expect(f.status).toBe('applied');
    expect(f.record.version).toBe(3);
    const res = await ctx.app.inject({ method: 'POST', url: `/v1/sync/conflicts/${a.conflictId}/resolve`, headers: { authorization: 'Bearer ' + to1.token }, payload: { resolution: 'keep_local' } });
    expect(res.statusCode).toBe(200);
  });

  it('hai máy cùng tạo báo công một ngày -> conflict duplicate_key', async () => {
    const [x] = await push(ctx.app, to1, [mutation('work_report', report({ reportDate: '2026-12-03' }))]);
    expect(x.status).toBe('applied');
    const [y] = await push(ctx.app, admin, [mutation('work_report', report({ reportDate: '2026-12-03' }))]);
    expect(y.status).toBe('conflict');
    expect(y.conflictKind).toBe('duplicate_key');
    expect(y.record.id).toBe(x.record.id);
  });

  it('xóa (soft delete) -> tombstone khi pull', async () => {
    const r = report({ reportDate: '2026-12-10' });
    const [c] = await push(ctx.app, to1, [mutation('work_report', r)]);
    const before = await pullAll(ctx.app, to1);
    const [d] = await push(ctx.app, to1, [{ ...mutation('work_report', r, c.record.version), op: 'delete', payload: undefined }]);
    expect(d.status).toBe('applied');
    const after = await pullAll(ctx.app, to1, before.cursor);
    const tomb = after.changes.find((x) => x.id === r.id);
    expect(tomb.deletedAt).not.toBeNull();
    expect(tomb.data).toBeNull();
  });
});

describe('sync: chốt công', () => {
  it('mỗi (ngày, tổ, loại công) tối đa 1 phiếu', async () => {
    const ids = team1Workers.slice(0, 5).map((w) => w.id);
    const sheet = (over = {}) => ({ id: randomUUID(), teamCode: '1', workDate: '2026-12-03', workType: 'main', garden: 'A', condition: null, note: '', closedAt: new Date().toISOString(), workerIds: ids, ...over });
    expect((await push(ctx.app, to1, [mutation('attendance_sheet', sheet())]))[0].status).toBe('applied');
    expect((await push(ctx.app, to1, [mutation('attendance_sheet', sheet({ workType: 'increase', garden: 'B' }))]))[0].status).toBe('applied');
    expect((await push(ctx.app, to1, [mutation('attendance_sheet', sheet())]))[0].conflictKind).toBe('duplicate_key');
  });
  it('không cho chốt công nhân tổ khác', async () => {
    const otherTeamWorker = (await pullAll(ctx.app, admin)).changes.find((c) => c.entity === 'worker' && c.data?.teamCode === '2');
    const [r] = await push(ctx.app, to1, [mutation('attendance_sheet', { id: randomUUID(), teamCode: '1', workDate: '2026-12-04', workType: 'main', garden: 'A', condition: null, note: '', closedAt: new Date().toISOString(), workerIds: [otherTeamWorker.id] })]);
    expect(r.status).toBe('rejected');
  });
});

describe('sync: sổ mủ, mủ chờ xe, phiếu phát sinh', () => {
  it('server cấp số chính thức khi 2 máy offline đề xuất cùng ID phiếu và mã chuyến', async () => {
    const w = team1Workers[0].id;
    const a = slipPayload({ vehicleCode: 'CT01', deliveryCode: 'T01-051226-001', slipDate: '2026-12-05', lines: [slipLine(w, 'A', [20, 20, 20])] });
    const b = slipPayload({ vehicleCode: 'CT01', deliveryCode: 'T01-051226-001', slipDate: '2026-12-05', lines: [slipLine(w, 'B', [10, 15])] });
    const [ra] = await push(ctx.app, to1, [mutation('latex_slip', a)]);
    const [rb] = await push(ctx.app, admin, [mutation('latex_slip', b)]);
    expect(ra.record.data.deliveryCode).toBe('T01-051226-001');
    expect(rb.record.data.deliveryCode).toBe('T01-051226-002');
    expect(ra.record.data.tripNo).toBe(1);
    expect(rb.record.data.tripNo).toBe(2);
  });

  it('KL85 do server tính lại; dữ liệu sai công thức bị từ chối', async () => {
    const line = { ...slipLine(team1Workers[0].id, 'A', [40, 40]), kl85: 999 };
    const [r] = await push(ctx.app, to1, [mutation('latex_slip', slipPayload({ slipDate: '2026-12-06', deliveryCode: 'T01-061226-001', lines: [line] }))]);
    expect(r.status).toBe('rejected');
  });

  it('phân bổ mủ chờ xe: không vượt KL còn lại, chặn sửa/đổi xe sai, xóa phiếu nguồn kéo theo phiếu phát sinh', async () => {
    const [w1, w2] = [team1Workers[1].id, team1Workers[2].id];
    const l1 = slipLine(w1, 'A', [50, 50]); // 100
    const l2 = slipLine(w2, 'A', [30]); // 30
    const slip = slipPayload({ slipDate: '2026-12-07', deliveryCode: 'T01-071226-001', lines: [l1, l2] });
    const [rs] = await push(ctx.app, to1, [mutation('latex_slip', slip)]);
    expect(rs.status).toBe('applied');

    const note = (kg1: number, kg2 = 0) => ({
      id: randomUUID(), code: 'PS-T01-071226-001', noteDate: '2026-12-07', vehicleCode: 'RM02', tripNo: 1, teamCode: '1',
      lines: [
        { id: randomUUID(), sourceSlipId: slip.id, sourceLineId: l1.id, workerId: w1, garden: 'A', kl100: kg1, kl85: Math.round(kg1 * 0.85) },
        ...(kg2 ? [{ id: randomUUID(), sourceSlipId: slip.id, sourceLineId: l2.id, workerId: w2, garden: 'A', kl100: kg2, kl85: Math.round(kg2 * 0.85) }] : []),
      ],
    });
    const n1 = note(80);
    const [r1] = await push(ctx.app, to1, [mutation('generated_note', n1)]);
    expect(r1.status).toBe('applied');
    // Máy khác (offline) cũng ghép 30kg của dòng 1 -> chỉ còn 20kg -> từ chối
    const [r2] = await push(ctx.app, admin, [mutation('generated_note', note(30))]);
    expect(r2.status).toBe('rejected');
    expect(r2.message).toMatch(/vượt quá/);
    const [r3] = await push(ctx.app, admin, [mutation('generated_note', note(20, 30))]);
    expect(r3.status).toBe('applied');
    expect(r3.record.data.code).toBe('PS-T01-071226-002');
    expect(r3.record.data.tripNo).toBe(2);

    // Sửa phiếu nguồn làm KL nhỏ hơn phần đã ghép -> từ chối
    const shrunk = { ...slip, lines: [{ ...l1, ...slipLine(w1, 'A', [60]), id: l1.id }, l2] };
    const [rx] = await push(ctx.app, to1, [mutation('latex_slip', shrunk, rs.record.version)]);
    expect(rx.status).toBe('rejected');
    // Đổi sang có xe khi đã ghép -> từ chối
    const [ry] = await push(ctx.app, to1, [mutation('latex_slip', { ...slip, vehicleCode: 'CT02' }, rs.record.version)]);
    expect(ry.status).toBe('rejected');

    // Xóa phiếu nguồn -> 2 phiếu phát sinh rỗng bị xóa theo
    const before = await pullAll(ctx.app, to1);
    const [del] = await push(ctx.app, to1, [{ ...mutation('latex_slip', slip, rs.record.version), op: 'delete', payload: undefined }]);
    expect(del.status).toBe('applied');
    const after = await pullAll(ctx.app, to1, before.cursor);
    const notes = after.changes.filter((c) => c.entity === 'generated_note');
    expect(notes.map((n) => n.id).sort()).toEqual([n1.id, r3.record.id].sort());
    expect(notes.every((n) => n.deletedAt)).toBe(true);
  });

  it('xóa phiếu phát sinh trả mủ về trạng thái chờ', async () => {
    const w = team1Workers[3].id;
    const l = slipLine(w, 'C', [40]);
    const slip = slipPayload({ slipDate: '2026-12-08', deliveryCode: 'T01-081226-001', lines: [l] });
    await push(ctx.app, to1, [mutation('latex_slip', slip)]);
    const n = { id: randomUUID(), code: 'PS-T01-081226-001', noteDate: '2026-12-08', vehicleCode: 'CT01', tripNo: 1, teamCode: '1', lines: [{ id: randomUUID(), sourceSlipId: slip.id, sourceLineId: l.id, workerId: w, garden: 'C', kl100: 40, kl85: 34 }] };
    const [c] = await push(ctx.app, to1, [mutation('generated_note', n)]);
    expect(c.status).toBe('applied');
    expect((await push(ctx.app, to1, [mutation('generated_note', { ...n, id: randomUUID() })]))[0].status).toBe('rejected');
    await push(ctx.app, to1, [{ ...mutation('generated_note', n, c.record.version), op: 'delete', payload: undefined }]);
    expect((await push(ctx.app, to1, [mutation('generated_note', { ...n, id: randomUUID(), lines: [{ ...n.lines[0], id: randomUUID() }] })]))[0].status).toBe('applied');
  });

  it('REST đọc phiếu theo phạm vi tổ', async () => {
    const r = await ctx.app.inject({ url: '/v1/latex-slips?from=2026-12-01&to=2026-12-31', headers: { authorization: 'Bearer ' + to2.token } });
    expect(r.json().total).toBe(0);
    const a = await ctx.app.inject({ url: '/v1/latex-slips?from=2026-12-01&to=2026-12-31', headers: { authorization: 'Bearer ' + admin.token } });
    expect(a.json().total).toBeGreaterThan(0);
  });
});

describe('mockup V21: cấu hình, vai trò, phiếu đo DRC', () => {
  const sheet = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(), teamCode: '1', workDate: '2026-11-20', workType: 'main', garden: 'A', condition: null, note: '', closedAt: new Date().toISOString(),
    workerIds: team1Workers.slice(0, 3).map((w) => w.id), ...over,
  });
  const putSettings = (token: string, body: unknown) => ctx.app.inject({ method: 'PUT', url: '/v1/settings', headers: { authorization: 'Bearer ' + token }, payload: body });
  const base = { quota: { default: { report: 1, main: 1, increase: 1, return: 1 }, teams: {} as Record<string, unknown> }, lock: { enabled: true, windows: [{ from: '00:00', to: '08:00' }, { from: '11:00', to: '15:00' }] } };

  it('Cấu hình: chỉ Admin lưu được; mặc định trả về trong /v1/reference', async () => {
    const ref = await ctx.app.inject({ url: '/v1/reference', headers: { authorization: 'Bearer ' + to1.token } });
    expect(ref.json().settings).toEqual(base);
    expect((await putSettings(to1.token, base)).statusCode).toBe(403);
    expect((await putSettings(admin.token, { ...base, lock: { enabled: true, windows: [{ from: '08:00', to: '08:00' }] } })).statusCode).toBe(400);
  });

  it('số phiếu chốt công / ngày theo Cấu hình: tổ 1 được 2 phiếu Lát cạo chính, phiếu thứ 3 bị từ chối; sửa phiếu cũ vẫn được', async () => {
    expect((await putSettings(admin.token, { ...base, quota: { ...base.quota, teams: { '1': { main: 2 } } } })).statusCode).toBe(200);
    const first = sheet();
    expect((await push(ctx.app, to1, [mutation('attendance_sheet', first)]))[0].status).toBe('applied');
    expect((await push(ctx.app, to1, [mutation('attendance_sheet', sheet({ garden: 'B' }))]))[0].status).toBe('applied');
    const [third] = await push(ctx.app, to1, [mutation('attendance_sheet', sheet({ garden: 'C' }))]);
    expect(third.status).toBe('rejected');
    expect(third.message).toContain('Đã tạo đủ 2 phiếu Lát cạo chính');
    // Giảm giới hạn về 1: sửa phiếu đã có vẫn được (không đổi ngày/tổ/loại)
    expect((await putSettings(admin.token, base)).statusCode).toBe(200);
    const [edit] = await push(ctx.app, to1, [mutation('attendance_sheet', { ...first, note: 'sửa' }, 1)]);
    expect(edit.status).toBe('applied');
  });

  it('Nhóm trưởng chỉ nhập sản lượng: không báo công, không chốt công; có phạm vi PC', async () => {
    const nt = await login(ctx.app, 'to1nt', 'Team@12345');
    expect(nt.user.roles).toEqual(['group']);
    expect([nt.user.pcFrom, nt.user.pcTo]).toEqual([31, null]);
    expect(to1.user.pcFrom).toBe(1);
    const [r] = await push(ctx.app, nt, [mutation('attendance_sheet', sheet({ workDate: '2026-11-21' }))]);
    expect(r.status).toBe('rejected');
    const [s] = await push(ctx.app, nt, [mutation('latex_slip', slipPayload({ slipDate: '2026-11-21', vehicleCode: 'CT02', deliveryCode: 'T01-211126-001', lines: [slipLine(team1Workers[40].id, 'A', [10])] }))]);
    expect(s.status).toBe('applied');
  });

  it('Admin tạo tài khoản Nhóm trưởng với phạm vi PC; PC bắt đầu > kết thúc bị từ chối', async () => {
    const mk = (payload: object) => ctx.app.inject({ method: 'POST', url: '/v1/users', headers: { authorization: 'Bearer ' + admin.token }, payload });
    expect((await mk({ username: 'nt-x', password: 'Passw0rd!', role: 'group', teamCode: '2', pcFrom: 40, pcTo: 10 })).statusCode).toBe(400);
    expect((await mk({ username: 'nt-x', password: 'Passw0rd!', role: 'group', teamCode: '2', pcFrom: 10, pcTo: 40 })).statusCode).toBe(200);
    const list = (await ctx.app.inject({ url: '/v1/users', headers: { authorization: 'Bearer ' + admin.token } })).json().items;
    expect(list.find((u: any) => u.username === 'nt-x')).toMatchObject({ teamCode: '2', pcFrom: 10, pcTo: 40, roles: ['group'] });
  });

  it('Phiếu đo DRC: KHĐT tạo được phiếu hôm nay, công thức kiểm tra ở server, lần đo do server cấp; tài khoản tổ không nhận được', async () => {
    const khdt = await login(ctx.app, 'khdt', 'Team@12345');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(new Date());
    const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    const ddmmyy = today.slice(8, 10) + today.slice(5, 7) + today.slice(2, 4);
    const [slip] = await push(ctx.app, to1, [mutation('latex_slip', slipPayload({ slipDate: today, vehicleCode: 'RM01', deliveryCode: `T01-${ddmmyy}-001`, lines: [slipLine(team1Workers[3].id, 'A', [60, 40])] }))]);
    expect(slip.status).toBe('applied');
    const drc = (over: Record<string, unknown> = {}) => ({
      id: randomUUID(), measureDate: today, sample: '1', deliveryKind: 'slip', deliveryId: slip.record.id, location: 'Vườn cây', latexType: 'MDC', method: 'Test nhanh',
      m1: 100, m2: 50, percent: 35, note: '', attempt: 1, ...over,
    });
    const [a] = await push(ctx.app, khdt, [mutation('drc_measurement', drc())]);
    expect(a.status).toBe('applied');
    const [b] = await push(ctx.app, khdt, [mutation('drc_measurement', drc())]); // máy khác cũng đề xuất lần đo 1
    expect(b.record.data.attempt).toBe(2);
    expect((await push(ctx.app, khdt, [mutation('drc_measurement', drc({ percent: 40 }))]))[0].status).toBe('rejected');
    const [late] = await push(ctx.app, khdt, [mutation('drc_measurement', drc({ measureDate: yesterday }))]);
    expect(late.status).toBe('rejected');
    expect((await push(ctx.app, to1, [mutation('drc_measurement', drc())]))[0].status).toBe('rejected');
    const teamPull = await pullAll(ctx.app, to1);
    expect(teamPull.changes.some((c) => c.entity === 'drc_measurement')).toBe(false);
    const khdtPull = await pullAll(ctx.app, khdt);
    expect(khdtPull.changes.filter((c) => c.entity === 'drc_measurement' && c.data).length).toBe(2);
    expect(khdtPull.changes.some((c) => c.entity === 'latex_slip' && c.id === slip.record.id)).toBe(true);
    const rest = await ctx.app.inject({ url: '/v1/drc-measurements', headers: { authorization: 'Bearer ' + to1.token } });
    expect(rest.statusCode).toBe(403);
  });
});
