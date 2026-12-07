import { describe, expect, it } from 'vitest';
import {
  buildWorkerCode,
  computeReportedQty,
  computeWeightLine,
  deliveryCode,
  distributeAllocation,
  generatePersonnelNumber,
  isWorkReportValid,
  kl85,
  latexSlipSchema,
  nextDeliveryCode,
  nextGeneratedCode,
  nextTripNo,
  parseWeights,
  waitingRows,
  aggregateDrc,
  calculateDrc,
  deliveryTeamCode,
  drcDateAllowed,
  gardenTotals,
  isLockOpen,
  nextDrcAttempt,
  normTeam,
  normalizeSettings,
  pcInRange,
  quotaFor,
  waitingPcRows,
  workReportError,
  workforceCounts,
  workReportSchema,
  type SlipLike,
} from '../src';

describe('Sổ mủ', () => {
  it('parseWeights giống mockup: tách ; , khoảng trắng, bỏ số <= 0 và chữ', () => {
    expect(parseWeights('20;20;20')).toEqual([20, 20, 20]);
    expect(parseWeights(' 90 ; 20,20  abc;0;-5;12.5;')).toEqual([90, 20, 20, 12.5]);
    expect(parseWeights('')).toEqual([]);
  });
  it('KL100 = tổng sọt, KL85 = round(KL100*85/100), số sọt', () => {
    expect(computeWeightLine([90, 20, 20])).toEqual({ weights: [90, 20, 20], kl100: 130, kl85: 111, basketCount: 3 });
    expect(kl85(560)).toBe(476);
    expect(kl85(130)).toBe(111); // 110.5 -> 111
    expect(computeWeightLine([0.1, 0.2]).kl100).toBe(0.3); // không lỗi dấu phẩy động
  });
  it('schema từ chối KL85/KL100 sai công thức và dòng trùng công nhân+vườn', () => {
    const line = { id: crypto.randomUUID(), workerId: crypto.randomUUID(), garden: 'A', ...computeWeightLine([20, 20]), note: '' };
    const base = { id: crypto.randomUUID(), slipDate: '2026-12-04', deliveryCode: '1-041226-001', teamCode: '1', vehicleCode: null, tripNo: 1, latexType: 'MDC', stimulant: true, pefc: true, note: '' };
    expect(latexSlipSchema.safeParse({ ...base, lines: [line] }).success).toBe(true);
    expect(latexSlipSchema.safeParse({ ...base, lines: [{ ...line, kl85: 40 }] }).success).toBe(false);
    expect(latexSlipSchema.safeParse({ ...base, lines: [line, { ...line, id: crypto.randomUUID() }] }).success).toBe(false);
  });
});

describe('Báo công', () => {
  it('SL báo công = Tổng − vắng − chưa có CN + cạo choàng', () => {
    expect(computeReportedQty({ totalPc: 62, pcNoWorker: 1, absentPc: 0, crossPc: 0 })).toBe(61);
    expect(computeReportedQty({ totalPc: 62, pcNoWorker: 1, absentPc: 3, crossPc: 2 })).toBe(60);
    expect(computeReportedQty({ totalPc: 62, pcNoWorker: 1, absentPc: -4, crossPc: -1 })).toBe(61);
  });
  it('không hợp lệ khi vắng + chưa có CN > tổng', () => {
    expect(isWorkReportValid({ totalPc: 10, pcNoWorker: 2, absentPc: 8, crossPc: 0 })).toBe(true);
    expect(isWorkReportValid({ totalPc: 10, pcNoWorker: 2, absentPc: 9, crossPc: 5 })).toBe(false);
  });
  it('đếm PC chưa có công nhân (không có tên La tinh)', () => {
    expect(workforceCounts([{ pc: 1, nameLatin: 'A' }, { pc: 14, nameLatin: '' }, { pc: 3, nameLatin: '  ' }])).toEqual({ totalPc: 3, pcNoWorker: 2 });
  });
  it('schema kiểm tra công thức', () => {
    const r = { id: crypto.randomUUID(), teamCode: '1', reportDate: '2026-12-04', mainGarden: 'A', increaseGarden: null, peelGarden: null, stimulantGarden: null, totalPc: 62, pcNoWorker: 1, absentPc: 2, crossPc: 1, reportedQty: 60, condition: 'Mưa bão', restReason: '' };
    expect(workReportSchema.safeParse(r).success).toBe(true);
    expect(workReportSchema.safeParse({ ...r, reportedQty: 61 }).success).toBe(false);
  });
});

describe('Mã nhân viên & mã phiếu', () => {
  it('Mã NV = {TN|BR}-{CCCD}-{5 số}', () => {
    expect(buildWorkerCode('TN', '012345678', '42')).toBe('TN-012345678-00042');
    expect(buildWorkerCode('BR', '99', '12345')).toBe('BR-99-12345');
    expect(buildWorkerCode('', '99', '1')).toBe('');
    expect(buildWorkerCode('TN', '12a', '1')).toBe('');
  });
  it('số thứ tự 5 chữ số không trùng', () => {
    const used = new Set(['00000', '00001']);
    let i = 0;
    const seq = [0, 0.00001, 0.5];
    expect(generatePersonnelNumber(used, () => seq[i++])).toBe('50000');
  });
  it('ID phiếu giao nhận {T01|BR1}-{ddmmyy}-{seq} tăng theo (tổ, ngày); phát sinh PS-... (mockup V21 deliveryTeamCode)', () => {
    expect(deliveryCode('1', '2026-12-04', 1)).toBe('T01-041226-001');
    expect(deliveryCode('10', '2026-12-04', 2)).toBe('T10-041226-002');
    expect(nextDeliveryCode(['T01-041226-001', 'T01-041226-002', 'T02-041226-005', 'T01-031226-009'], '1', '2026-12-04')).toBe('T01-041226-003');
    expect(nextGeneratedCode([], 'BR1', '2026-12-04')).toBe('PS-BR1-041226-001');
    expect([deliveryTeamCode('3'), deliveryTeamCode('T03'), deliveryTeamCode('br02'), deliveryTeamCode(''), deliveryTeamCode('X9')]).toEqual(['T03', 'T03', 'BR2', 'ALL', 'X9']);
  });
  it('mã chuyến = max(cùng ngày + cùng xe) + 1', () => {
    const trips = [
      { date: '2026-12-04', vehicleCode: 'CT01', tripNo: 1 },
      { date: '2026-12-04', vehicleCode: 'CT01', tripNo: 2 },
      { date: '2026-12-04', vehicleCode: null, tripNo: 1 },
      { date: '2026-12-03', vehicleCode: 'CT01', tripNo: 7 },
    ];
    expect(nextTripNo(trips, '2026-12-04', 'CT01')).toBe(3);
    expect(nextTripNo(trips, '2026-12-04', null)).toBe(2);
    expect(nextTripNo(trips, '2026-12-04', 'RM02')).toBe(1);
  });
});

describe('Mủ chờ xe & phân bổ', () => {
  const slip: SlipLike = {
    id: 's1', slipDate: '2026-12-04', deliveryCode: '1-041226-001', teamCode: '1', vehicleCode: null, latexType: 'MDC', stimulant: true, pefc: true,
    lines: [
      { id: 'l1', workerId: 'w1', garden: 'A', kl100: 100, kl85: 85 },
      { id: 'l2', workerId: 'w2', garden: 'A', kl100: 30, kl85: 26 },
      { id: 'l3', workerId: 'w3', garden: 'B', kl100: 40, kl85: 34 },
    ],
  };
  it('gộp theo (phiếu, vườn), trừ phần đã ghép, trạng thái', () => {
    const rows = waitingRows([slip], [{ sourceSlipId: 's1', sourceLineId: 'l1', garden: 'A', kl100: 50 }]);
    expect(rows.map((r) => [r.garden, r.total, r.allocated, r.remain, r.status])).toEqual([
      ['A', 130, 50, 80, 'Ghép một phần'],
      ['B', 40, 0, 40, 'Chưa ghép'],
    ]);
    expect(waitingRows([{ ...slip, vehicleCode: 'CT01' }], [])).toHaveLength(0);
  });
  it('phân bổ FIFO xuống từng công nhân, bỏ qua phần đã phân bổ', () => {
    const lines = distributeAllocation(slip, 'A', 70, new Map([['l1', 50]]));
    expect(lines.map((l) => [l.sourceLineId, l.kl100, l.kl85])).toEqual([
      ['l1', 50, 43],
      ['l2', 20, 17],
    ]);
    expect(() => distributeAllocation(slip, 'A', 200, new Map())).toThrow();
  });
});

describe('Mockup V21', () => {
  it('báo công: SL báo công không được vượt Tổng số PC; PC chưa có CN nhập tay', () => {
    expect(isWorkReportValid({ totalPc: 10, pcNoWorker: 0, absentPc: 0, crossPc: 1 })).toBe(false);
    expect(workReportError({ totalPc: 10, pcNoWorker: 0, absentPc: 0, crossPc: 1 })).toContain('không được vượt Tổng số PC (10)');
    expect(isWorkReportValid({ totalPc: 10, pcNoWorker: 2, absentPc: 1, crossPc: 3 })).toBe(true);
    expect(computeReportedQty({ totalPc: 10, pcNoWorker: 2, absentPc: 1, crossPc: 3 })).toBe(10);
    expect(workReportSchema.safeParse({ id: '6b0c3c6e-0d3f-4a8e-9a6e-2f5b2b8c1a01', teamCode: '1', reportDate: '2026-12-04', mainGarden: 'A', increaseGarden: null, peelGarden: null, stimulantGarden: null, totalPc: 10, pcNoWorker: 0, absentPc: 0, crossPc: 1, reportedQty: 11, condition: null, restReason: '' }).success).toBe(false);
  });
  it('mủ chờ xe gộp theo (ngày, tổ, số phần cây), KL85 còn chờ trừ KL85 đã phân bổ', () => {
    const slip: SlipLike = {
      id: 's1', slipDate: '2026-12-04', deliveryCode: 'T01-041226-001', teamCode: '1', vehicleCode: null, latexType: 'MDC', stimulant: true, pefc: true,
      lines: [
        { id: 'l1', workerId: 'p1', garden: 'A', kl100: 100, kl85: 85 },
        { id: 'l2', workerId: 'p2', garden: 'A', kl100: 30, kl85: 26 },
        { id: 'l3', workerId: 'p1', garden: 'B', kl100: 40, kl85: 34 },
      ],
    };
    const pcs: Record<string, { teamCode: string; pc: number }> = { p1: { teamCode: '1', pc: 2 }, p2: { teamCode: '1', pc: 1 } };
    const rows = waitingPcRows([slip], [{ sourceSlipId: 's1', sourceLineId: 'l1', kl100: 50, kl85: 43 }], (id) => pcs[id]);
    expect(rows.map((r) => [r.pc, r.remain, r.remain85, r.allocated, r.status])).toEqual([
      [1, 30, 26, 0, 'Chưa ghép'],
      [2, 90, 76, 50, 'Ghép một phần'],
    ]);
    expect(rows[1].gardens).toEqual({ A: { remain: 50, remain85: 42 }, B: { remain: 40, remain85: 34 } });
    expect(rows[1].sourceCodes).toEqual(['T01-041226-001']);
    expect(gardenTotals([{ garden: 'B', kl100: 10, kl85: 9 }, { garden: 'A', kl100: 5, kl85: 4 }, { garden: 'B', kl100: 1, kl85: 1 }])).toEqual([
      { garden: 'A', kl100: 5, kl85: 4 },
      { garden: 'B', kl100: 11, kl85: 10 },
    ]);
  });
  it('số phần cây: chuẩn hóa tổ, phạm vi PC của tài khoản', () => {
    expect([normTeam('Tổ 01'), normTeam('t1'), normTeam('BR 02'), normTeam(10)]).toEqual(['1', '1', 'BR2', '10']);
    expect([pcInRange(30, 1, 30), pcInRange(31, 1, 30), pcInRange(31, 31, null), pcInRange(5, null, null)]).toEqual([true, false, true, true]);
  });
  it('cấu hình: số phiếu/ngày theo tổ (trống = mặc định), khung giờ mở form kể cả qua nửa đêm', () => {
    const s = normalizeSettings({ quota: { default: { report: 1, main: 2, increase: 1, return: 1 }, teams: { '3': { main: 4 } } }, lock: { enabled: true, windows: [{ from: '22:00', to: '02:00' }, { from: '11:00', to: '15:00' }] } });
    expect([quotaFor(s, '1', 'main'), quotaFor(s, '3', 'main'), quotaFor(s, '3', 'report')]).toEqual([2, 4, 1]);
    const at = (h: number, m = 0) => new Date(2026, 11, 4, h, m);
    expect([isLockOpen(s, at(23)), isLockOpen(s, at(1, 59)), isLockOpen(s, at(2)), isLockOpen(s, at(11)), isLockOpen(s, at(15))]).toEqual([true, true, false, true, false]);
    expect(isLockOpen({ ...s, lock: { enabled: false, windows: [] } }, at(9))).toBe(true);
    expect(normalizeSettings(null).lock.windows).toEqual([{ from: '00:00', to: '08:00' }, { from: '11:00', to: '15:00' }]);
  });
  it('DRC: Test nhanh = m2×0,7/m1×100, Sấy mẫu = m2/m1×100; hạn sửa; lần đo; tổng hợp trung bình', () => {
    expect(calculateDrc('Test nhanh', 100, 50)).toBe(35);
    expect(calculateDrc('Sấy mẫu', 3, 1)).toBe(33.333333);
    expect([calculateDrc('Sấy mẫu', 0, 1), calculateDrc('Sấy mẫu', 1, -1), calculateDrc('Sấy mẫu', '', 1)]).toEqual([null, null, null]);
    const today = '2026-12-07';
    expect([drcDateAllowed('2026-12-07', 'station', today), drcDateAllowed('2026-12-06', 'station', today)]).toEqual([true, false]);
    expect([drcDateAllowed('2026-12-03', 'admin', today), drcDateAllowed('2026-12-02', 'admin', today), drcDateAllowed('2026-12-08', 'admin', today)]).toEqual([true, false, false]);
    const key = { sample: '1', deliveryId: 'd1', location: 'Vườn cây', method: 'Test nhanh', latexType: 'MDC' };
    const rows = [{ id: 'a', ...key, attempt: 1, percent: 30 }, { id: 'b', ...key, attempt: 2, percent: 40 }, { id: 'c', ...key, location: 'Trạm cân', attempt: 5, percent: 1 }];
    expect(nextDrcAttempt(rows, key)).toBe(3);
    expect(nextDrcAttempt(rows, key, 'b')).toBe(2);
    expect(aggregateDrc(rows.slice(0, 2))).toBe(35);
    expect(aggregateDrc([])).toBeNull();
  });
});
