/**
 * Công thức nghiệp vụ dùng chung client/server.
 * Mọi công thức giữ đúng như mockup (xem docs/MOCKUP_ANALYSIS.md §2).
 */
import { GARDENS, QUOTA_KINDS, type DrcMethod, type Garden, type QuotaKind } from './constants';

/** Làm tròn 2 chữ số thập phân để tránh sai số dấu phẩy động (100.1 + 0.2). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * mockup: value.split(/[;,\s]+/).map(Number).filter(x => Number.isFinite(x) && x > 0)
 */
export function parseWeights(raw: string | null | undefined): number[] {
  return String(raw ?? '')
    .split(/[;,\s]+/)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x) && x > 0)
    .map(round2);
}

export function sum(values: readonly number[]): number {
  return round2(values.reduce((a, b) => a + b, 0));
}

/** mockup: Math.round(total * 85 / 100) — làm tròn tới kg nguyên. */
export function kl85(kl100: number): number {
  return Math.round((kl100 * 85) / 100);
}

export interface WeightLine {
  weights: number[];
  kl100: number;
  kl85: number;
  basketCount: number;
}
export function computeWeightLine(weights: number[]): WeightLine {
  const kl100 = sum(weights);
  return { weights, kl100, kl85: kl85(kl100), basketCount: weights.length };
}

// ---------------------------------------------------------------- Báo công

export interface WorkReportInput {
  totalPc: number;
  pcNoWorker: number;
  absentPc: number;
  crossPc: number;
}
/** SL báo công = Tổng số PC − Số PC vắng − Số PC chưa có CN + Số PC cạo choàng */
export function computeReportedQty(i: WorkReportInput): number {
  const absent = Math.max(0, Number(i.absentPc) || 0);
  const cross = Math.max(0, Number(i.crossPc) || 0);
  return i.totalPc - absent - i.pcNoWorker + cross;
}
/** Hợp lệ khi vắng + chưa có CN ≤ tổng và 0 ≤ SL báo công ≤ tổng (mockup V21). */
export function isWorkReportValid(i: WorkReportInput): boolean {
  const absent = Math.max(0, Number(i.absentPc) || 0);
  const reported = computeReportedQty(i);
  return absent + i.pcNoWorker <= i.totalPc && reported >= 0 && reported <= i.totalPc;
}
/** Thông báo lỗi báo công giống mockup; '' khi hợp lệ. */
export function workReportError(i: WorkReportInput): string {
  if (isWorkReportValid(i)) return '';
  const reported = computeReportedQty(i);
  if (reported > i.totalPc) return `SL báo công (${reported}) không được vượt Tổng số PC (${i.totalPc}). Vui lòng kiểm tra số PC cạo choàng.`;
  return `Chưa hợp lệ: Số PC vắng + Số PC chưa có CN không được lớn hơn Tổng số PC (${i.totalPc}).`;
}

export interface WorkerLike {
  pc: number | string;
  nameLatin?: string | null;
  teamCode?: string | null;
}
/** Tổng số PC = số dòng nhân công; Số PC chưa có CN = có PC nhưng không có tên La tinh. */
export function workforceCounts(workers: readonly WorkerLike[]) {
  return {
    totalPc: workers.length,
    pcNoWorker: workers.filter((w) => w.pc !== '' && w.pc != null && !String(w.nameLatin ?? '').trim()).length,
  };
}

// ---------------------------------------------------------------- Mã nhân viên

/** Mã nhân viên = {TN|BR}-{CCCD}-{5 số}. Trả '' nếu chưa đủ dữ liệu hợp lệ. */
export function buildWorkerCode(companyCode: string | null | undefined, citizenId: string, personnelNumber: string): string {
  const cid = String(citizenId ?? '').trim();
  const num = String(personnelNumber ?? '').trim();
  if (!companyCode || !['TN', 'BR'].includes(companyCode)) return '';
  if (!/^[0-9]+(?:\([0-9]+\))?$/.test(cid) || !/^[0-9]{1,5}$/.test(num)) return '';
  return `${companyCode}-${cid}-${num.padStart(5, '0')}`;
}

export function personnelNumberOf(w: { code?: string; personnelNumber?: string | null }): string {
  if (w.personnelNumber) return w.personnelNumber;
  const m = String(w.code ?? '').match(/^(TN|BR)-[0-9]+(?:\([0-9]+\))?-([0-9]{5})$/);
  return m ? m[2] : '';
}

/** Sinh ngẫu nhiên số thứ tự 5 chữ số chưa dùng. `rand` trả [0,1). */
export function generatePersonnelNumber(used: Iterable<string>, rand: () => number = Math.random): string {
  const usedSet = new Set(used);
  if (usedSet.size >= 100000) throw new Error('Đã hết số thứ tự nhân viên 5 chữ số');
  // Thử ngẫu nhiên trước (nhanh), sau đó quét tuần tự nếu cần
  for (let i = 0; i < 200; i++) {
    const v = String(Math.floor(rand() * 100000)).padStart(5, '0');
    if (!usedSet.has(v)) return v;
  }
  const available: string[] = [];
  for (let n = 0; n < 100000; n++) {
    const v = String(n).padStart(5, '0');
    if (!usedSet.has(v)) available.push(v);
  }
  return available[Math.floor(rand() * available.length)];
}

// ---------------------------------------------------------------- Mã phiếu / mã chuyến

/** 'YYYY-MM-DD' -> 'ddmmyy' */
export function ddmmyy(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}${m}${y.slice(2)}`;
}

/**
 * Mã tổ dùng trong ID phiếu và hiển thị (mockup deliveryTeamCode): 1..10 -> T01..T10, BR1..BR6 giữ nguyên, rỗng -> ALL.
 */
export function deliveryTeamCode(team: string | null | undefined): string {
  const value = String(team ?? '').trim().toUpperCase();
  const numeric = value.match(/^(?:T)?(0?[1-9]|10)$/);
  if (numeric) return 'T' + String(Number(numeric[1])).padStart(2, '0');
  const royal = value.match(/^BR0?([1-6])$/);
  return royal ? 'BR' + royal[1] : value || 'ALL';
}
export function deliveryPrefix(team: string, isoDate: string): string {
  return `${deliveryTeamCode(team)}-${ddmmyy(isoDate)}-`;
}
export function generatedPrefix(team: string, isoDate: string): string {
  return `PS-${deliveryTeamCode(team)}-${ddmmyy(isoDate)}-`;
}
/** ID phiếu giao nhận: {T01|BR1}-{ddmmyy}-{seq3} */
export function deliveryCode(team: string, isoDate: string, seq: number): string {
  return deliveryPrefix(team, isoDate) + String(seq).padStart(3, '0');
}
/** ID phiếu phát sinh: PS-{T01|BR1}-{ddmmyy}-{seq3} */
export function generatedCode(team: string, isoDate: string, seq: number): string {
  return generatedPrefix(team, isoDate) + String(seq).padStart(3, '0');
}

/** Lấy seq lớn nhất từ danh sách mã có cùng tiền tố. */
export function maxSeq(codes: Iterable<string>, prefix: string): number {
  let max = 0;
  for (const c of codes) {
    if (!c.startsWith(prefix)) continue;
    const n = Number(c.slice(prefix.length));
    if (Number.isFinite(n)) max = Math.max(max, n);
  }
  return max;
}
export function nextDeliveryCode(existing: Iterable<string>, team: string, isoDate: string): string {
  return deliveryCode(team, isoDate, maxSeq(existing, deliveryPrefix(team, isoDate)) + 1);
}
export function nextGeneratedCode(existing: Iterable<string>, team: string, isoDate: string): string {
  return generatedCode(team, isoDate, maxSeq(existing, generatedPrefix(team, isoDate)) + 1);
}

/**
 * Mã chuyến = max(mã chuyến cùng ngày + cùng xe) + 1.
 * Q6: dùng chung dãy cho phiếu sổ mủ và phiếu phát sinh.
 */
export function nextTripNo(trips: Iterable<{ date: string; vehicleCode: string | null; tripNo: number }>, date: string, vehicleCode: string | null): number {
  let max = 0;
  for (const t of trips) if (t.date === date && (t.vehicleCode ?? null) === (vehicleCode ?? null)) max = Math.max(max, Number(t.tripNo) || 0);
  return max + 1;
}

// ---------------------------------------------------------------- Mủ chờ xe & phân bổ

export interface SlipLineLike {
  id: string;
  workerId: string;
  garden: Garden;
  kl100: number;
  kl85: number;
}
export interface SlipLike {
  id: string;
  slipDate: string;
  deliveryCode: string;
  teamCode: string;
  vehicleCode: string | null;
  latexType: string;
  stimulant: boolean;
  pefc: boolean;
  lines: SlipLineLike[];
  deletedAt?: string | null;
}
export interface AllocationLike {
  sourceSlipId: string;
  sourceLineId: string;
  garden: Garden;
  kl100: number;
}

export interface WaitingRow {
  slip: SlipLike;
  garden: Garden;
  total: number;
  kl85: number;
  allocated: number;
  remain: number;
  status: 'Chưa ghép' | 'Ghép một phần';
}

/** Tổng KL đã phân bổ theo (slipId|garden) và theo lineId. */
export function allocationIndex(allocs: Iterable<AllocationLike>) {
  const byGarden = new Map<string, number>();
  const byLine = new Map<string, number>();
  for (const a of allocs) {
    const k = `${a.sourceSlipId}|${a.garden}`;
    byGarden.set(k, round2((byGarden.get(k) ?? 0) + Number(a.kl100)));
    byLine.set(a.sourceLineId, round2((byLine.get(a.sourceLineId) ?? 0) + Number(a.kl100)));
  }
  return { byGarden, byLine };
}

/** Mủ chờ xe: phiếu "Không có xe", gộp theo (phiếu, vườn), chỉ dòng còn lại > 0. */
export function waitingRows(slips: Iterable<SlipLike>, allocs: Iterable<AllocationLike>): WaitingRow[] {
  const { byGarden } = allocationIndex(allocs);
  const rows: WaitingRow[] = [];
  for (const slip of slips) {
    if (slip.deletedAt || slip.vehicleCode) continue;
    for (const garden of GARDENS) {
      const ls = slip.lines.filter((l) => l.garden === garden);
      if (!ls.length) continue;
      const total = sum(ls.map((l) => Number(l.kl100)));
      const allocated = byGarden.get(`${slip.id}|${garden}`) ?? 0;
      const remain = round2(Math.max(0, total - allocated));
      if (remain <= 0) continue;
      rows.push({ slip, garden, total, kl85: sum(ls.map((l) => Number(l.kl85))), allocated, remain, status: allocated > 0 ? 'Ghép một phần' : 'Chưa ghép' });
    }
  }
  return rows;
}

export interface AllocatedLine {
  sourceSlipId: string;
  sourceLineId: string;
  workerId: string;
  garden: Garden;
  kl100: number;
  kl85: number;
}
/**
 * Phân bổ `kg` của (slip, garden) xuống từng dòng công nhân theo thứ tự (FIFO),
 * bỏ qua phần đã phân bổ trước đó của từng dòng. Giữ logic addGeneratedLinesV20.
 */
export function distributeAllocation(slip: SlipLike, garden: Garden, kg: number, alreadyByLine: Map<string, number>): AllocatedLine[] {
  const out: AllocatedLine[] = [];
  let left = round2(kg);
  for (const line of slip.lines.filter((l) => l.garden === garden)) {
    if (left <= 0) break;
    const available = round2(Math.max(0, Number(line.kl100) - (alreadyByLine.get(line.id) ?? 0)));
    const take = round2(Math.min(left, available));
    if (take <= 0) continue;
    out.push({ sourceSlipId: slip.id, sourceLineId: line.id, workerId: line.workerId, garden, kl100: take, kl85: kl85(take) });
    left = round2(left - take);
  }
  if (left > 0.0001) throw new Error(`KL phân bổ vượt quá KL còn lại của vườn ${garden}`);
  return out;
}

// ---------------------------------------------------------------- Mủ chờ xe theo số phần cây (mockup V21)

export interface AllocLineLike {
  sourceSlipId: string;
  sourceLineId: string;
  kl100: number;
  kl85: number;
}
export interface WaitingPcRow {
  date: string;
  teamCode: string;
  workerId: string;
  pc: number | null;
  total: number;
  kl85: number;
  allocated: number;
  remain: number;
  remain85: number;
  gardens: Partial<Record<Garden, { remain: number; remain85: number }>>;
  sourceCodes: string[];
  status: 'Chưa ghép' | 'Ghép một phần';
}
/**
 * mockup waitingEmployeeRows: phiếu "Không có xe", gộp theo (ngày, tổ, số phần cây);
 * mỗi vườn còn chờ KL100 = tổng − đã phân bổ, KL85 còn chờ = KL85 − KL85 đã phân bổ.
 * Phần đã phân bổ lấy chính xác theo từng dòng nguồn (sourceLineId) của phiếu phát sinh.
 */
export function waitingPcRows(
  slips: Iterable<SlipLike>,
  allocs: Iterable<AllocLineLike>,
  workerOf: (workerId: string) => { teamCode: string; pc: number } | undefined,
): WaitingPcRow[] {
  const by100 = new Map<string, number>();
  const by85 = new Map<string, number>();
  for (const a of allocs) {
    by100.set(a.sourceLineId, round2((by100.get(a.sourceLineId) ?? 0) + Number(a.kl100)));
    by85.set(a.sourceLineId, round2((by85.get(a.sourceLineId) ?? 0) + Number(a.kl85)));
  }
  const rows = new Map<string, WaitingPcRow>();
  for (const slip of slips) {
    if (slip.deletedAt || slip.vehicleCode) continue;
    for (const garden of GARDENS) {
      const perWorker = new Map<string, { total: number; kl85: number; allocated: number; used85: number }>();
      for (const line of slip.lines.filter((l) => l.garden === garden)) {
        const total = Number(line.kl100) || 0;
        const allocated = Math.min(total, by100.get(line.id) ?? 0);
        const item = perWorker.get(line.workerId) ?? { total: 0, kl85: 0, allocated: 0, used85: 0 };
        item.total = round2(item.total + total);
        item.kl85 = round2(item.kl85 + (Number(line.kl85) || 0));
        item.allocated = round2(item.allocated + allocated);
        item.used85 = round2(item.used85 + (by85.get(line.id) ?? 0));
        perWorker.set(line.workerId, item);
      }
      for (const [workerId, item] of perWorker) {
        const remain = round2(Math.max(0, item.total - item.allocated));
        if (remain <= 0) continue;
        const w = workerOf(workerId);
        const teamCode = w?.teamCode || slip.teamCode;
        const key = `${slip.slipDate}|${teamCode}|${workerId}`;
        let row = rows.get(key);
        if (!row) {
          row = { date: slip.slipDate, teamCode, workerId, pc: w?.pc ?? null, total: 0, kl85: 0, allocated: 0, remain: 0, remain85: 0, gardens: {}, sourceCodes: [], status: 'Chưa ghép' };
          rows.set(key, row);
        }
        const remain85 = round2(Math.max(0, item.kl85 - item.used85));
        row.total = round2(row.total + item.total);
        row.kl85 = round2(row.kl85 + item.kl85);
        row.allocated = round2(row.allocated + item.allocated);
        row.remain = round2(row.remain + remain);
        row.remain85 = round2(row.remain85 + remain85);
        const g = row.gardens[garden] ?? { remain: 0, remain85: 0 };
        g.remain = round2(g.remain + remain);
        g.remain85 = round2(g.remain85 + remain85);
        row.gardens[garden] = g;
        if (!row.sourceCodes.includes(slip.deliveryCode)) row.sourceCodes.push(slip.deliveryCode);
      }
    }
  }
  return [...rows.values()]
    .map((r) => ({ ...r, status: (r.allocated > 0 ? 'Ghép một phần' : 'Chưa ghép') as WaitingPcRow['status'] }))
    .sort((a, b) => a.date.localeCompare(b.date) || compareTeam(a.teamCode, b.teamCode) || (a.pc ?? 0) - (b.pc ?? 0));
}

/** Tổng hợp KL theo vườn của phiếu giao nhận (mockup generatedGardenTotals). */
export function gardenTotals(lines: Iterable<{ garden: string; kl100: number; kl85: number }>) {
  const groups = new Map<string, { garden: string; kl100: number; kl85: number }>();
  for (const l of lines) {
    const g = groups.get(l.garden) ?? { garden: l.garden, kl100: 0, kl85: 0 };
    g.kl100 = round2(g.kl100 + Number(l.kl100));
    g.kl85 = round2(g.kl85 + Number(l.kl85));
    groups.set(l.garden, g);
  }
  return [...groups.values()].sort((a, b) => a.garden.localeCompare(b.garden));
}

// ---------------------------------------------------------------- Số phần cây

/** So sánh mã tổ theo thứ tự tự nhiên (1, 2, …, 10, BR1, …). */
export function compareTeam(a: string, b: string): number {
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}
/** mockup normTeam: "Tổ 01", "T1", "1" -> "1"; "BR 02" -> "BR2". */
export function normTeam(v: unknown): string {
  const t = String(v ?? '').trim().toUpperCase();
  const m = t.match(/^(?:TỔ|TO|T)?\s*0*(\d+)$/);
  if (m) return String(Number(m[1]));
  const b = t.match(/^BR\s*0*(\d+)$/);
  return b ? 'BR' + Number(b[1]) : t;
}
/** Mã của một số phần cây: "{tổ}-{số phần cây}" (mockup pcCode). */
export function pcCode(team: string, pc: number | string): string {
  return `${team}-${pc}`;
}
/** Phạm vi số phần cây được nhập sản lượng của tài khoản tổ (null = không giới hạn). */
export function pcInRange(pc: number, from: number | null | undefined, to: number | null | undefined): boolean {
  if (!Number.isFinite(pc)) return true;
  return (!from || pc >= from) && (!to || pc <= to);
}
export function pcRangeText(from: number | null | undefined, to: number | null | undefined): string {
  return from || to ? `PC ${from || 1}${to ? '–' + to : ' trở đi'}` : 'tất cả PC';
}

// ---------------------------------------------------------------- Cấu hình: số phiếu/ngày + khung giờ

export interface LockWindow {
  from: string;
  to: string;
}
export interface AppSettings {
  quota: { default: Record<QuotaKind, number>; teams: Record<string, Partial<Record<QuotaKind, number>>> };
  lock: { enabled: boolean; windows: LockWindow[] };
}
/** Mặc định giống mockup: mỗi loại 1 phiếu; mở form 00:00–08:00 và 11:00–15:00. */
export const DEFAULT_SETTINGS: AppSettings = {
  quota: { default: { report: 1, main: 1, increase: 1, return: 1 }, teams: {} },
  lock: { enabled: true, windows: [{ from: '00:00', to: '08:00' }, { from: '11:00', to: '15:00' }] },
};
export function normalizeSettings(s: Partial<AppSettings> | null | undefined): AppSettings {
  const d = DEFAULT_SETTINGS;
  const def = { ...d.quota.default };
  for (const k of QUOTA_KINDS) {
    const v = Number(s?.quota?.default?.[k]);
    if (Number.isInteger(v) && v >= 1) def[k] = v;
  }
  return {
    quota: { default: def, teams: s?.quota?.teams ?? {} },
    lock: { enabled: s?.lock?.enabled !== false, windows: Array.isArray(s?.lock?.windows) ? s!.lock!.windows : d.lock.windows },
  };
}
/** mockup quotaFor: giá trị riêng của tổ nếu > 0, ngược lại giá trị mặc định (tối thiểu 1). */
export function quotaFor(settings: AppSettings, team: string | null | undefined, kind: QuotaKind): number {
  const v = Number(team ? settings.quota.teams[team]?.[kind] : undefined);
  return v > 0 ? v : Math.max(1, Number(settings.quota.default[kind]) || 1);
}
const toMin = (s: string) => {
  const [h, m] = String(s || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
/** mockup lockState: đang trong một khung giờ mở form? Khung qua nửa đêm (from > to) được hỗ trợ. */
export function isLockOpen(settings: AppSettings, now: Date = new Date()): boolean {
  if (!settings.lock.enabled) return true;
  const m = now.getHours() * 60 + now.getMinutes();
  return settings.lock.windows.some((w) => {
    const f = toMin(w.from);
    const t = toMin(w.to);
    return f < t ? m >= f && m < t : f > t ? m >= f || m < t : false;
  });
}
export function lockWindowsText(settings: AppSettings): string {
  return settings.lock.windows.map((w) => `${w.from}–${w.to}`).join(', ') || 'không có khung giờ nào';
}

// ---------------------------------------------------------------- DRC (mockup V21)

/**
 * DRC (%): Test nhanh = m2 × 0,7 / m1 × 100; Sấy mẫu = m2 / m1 × 100. null khi thiếu/không hợp lệ (m1 > 0, m2 ≥ 0).
 * Kết quả làm tròn 6 chữ số thập phân như mockup (Number(result.toFixed(6))).
 */
export function calculateDrc(method: DrcMethod | string | null | undefined, m1: number | string | null | undefined, m2: number | string | null | undefined): number | null {
  if (!method || m1 === '' || m2 === '' || m1 == null || m2 == null) return null;
  const a = Number(m1);
  const b = Number(m2);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b < 0) return null;
  const ratio = method === 'Test nhanh' ? (b * 0.7) / a : method === 'Sấy mẫu' ? b / a : null;
  return ratio === null ? null : Number((ratio * 100).toFixed(6));
}
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Được tạo/sửa phiếu đo DRC của ngày `date`? KHĐT: chỉ hôm nay; Admin: 5 ngày gần nhất (hôm nay và 4 ngày trước). */
export function drcDateAllowed(date: string, role: 'admin' | 'station' | string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return false;
  const age = (Date.parse(today + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 86400000;
  return Number.isInteger(age) && age >= 0 && (role === 'admin' ? age < 5 : role === 'station' && age === 0);
}
export function earliestDrcDate(today: string): string {
  return addDays(today, -4);
}
export interface DrcRowLike {
  id?: string;
  sample: string;
  deliveryId: string;
  location: string;
  method: string;
  latexType: string;
  percent: number | null;
  m1?: number | null;
  m2?: number | null;
  attempt?: number;
  updatedAt?: string;
  measureDate?: string;
}
/** Lần đo = 1 + lần đo lớn nhất của cùng (mã mẫu, ID phiếu giao nhận, địa điểm, phương pháp, loại mủ). */
export function nextDrcAttempt(rows: Iterable<DrcRowLike>, key: Omit<DrcRowLike, 'percent'>, excludeId?: string): number {
  let max = 0;
  for (const r of rows) {
    if (excludeId && r.id === excludeId) continue;
    if (r.sample === key.sample && r.deliveryId === key.deliveryId && r.location === key.location && r.method === key.method && r.latexType === key.latexType) max = Math.max(max, r.attempt || 0);
  }
  return max + 1;
}
/** Tổng hợp DRC tổ (mockup aggregate). Mặc định 'mean' = trung bình cộng các lần đo. */
export function aggregateDrc(rows: readonly DrcRowLike[], rule: 'mean' | 'latest' | 'weighted' = 'mean'): number | null {
  const valid = rows.filter((r) => r.percent !== null && Number.isFinite(Number(r.percent)));
  if (!valid.length) return null;
  if (valid.length === 1) return Number(valid[0].percent);
  if (rule === 'mean') return valid.reduce((n, r) => n + Number(r.percent), 0) / valid.length;
  if (rule === 'latest') return Number(valid.slice().sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || '')).at(-1)!.percent);
  const m1 = valid.reduce((n, r) => n + Number(r.m1 || 0), 0);
  const m2 = valid.reduce((n, r) => n + Number(r.m2 || 0), 0);
  return m1 > 0 ? (m2 / m1) * (valid[0].method === 'Test nhanh' ? 0.7 : 1) * 100 : null;
}
/** Nhóm DRC tổ theo (ngày, mã mẫu, loại mủ, phương pháp), mới nhất trước. */
export function groupDrcTeams<T extends DrcRowLike & { measureDate: string }>(rows: Iterable<T>) {
  const map = new Map<string, { date: string; sample: string; latexType: string; method: string; rows: T[] }>();
  for (const r of rows) {
    const key = JSON.stringify([r.measureDate, r.sample, r.latexType, r.method]);
    if (!map.has(key)) map.set(key, { date: r.measureDate, sample: r.sample, latexType: r.latexType, method: r.method, rows: [] });
    map.get(key)!.rows.push(r);
  }
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date) || compareTeam(a.sample, b.sample) || a.method.localeCompare(b.method));
}

// ---------------------------------------------------------------- Ngày

/** Ngày địa phương dạng YYYY-MM-DD (mockup localISO). */
export function localISO(d: Date = new Date()): string {
  const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return x.toISOString().slice(0, 10);
}
export function formatDateVN(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
export function formatNumber(n: number): string {
  return Number(round2(Number(n) || 0)).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}
export function daysInMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const n = new Date(y, m, 0).getDate();
  const pad = (v: number) => String(v).padStart(2, '0');
  return Array.from({ length: n }, (_, i) => {
    const d = i + 1;
    return { d, iso: `${y}-${pad(m)}-${pad(d)}`, label: `${pad(d)}/${pad(m)}`, sun: new Date(y, m - 1, d).getDay() === 0 };
  });
}
