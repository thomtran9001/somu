/**
 * Thao tác nghiệp vụ trên database cục bộ. Mọi thao tác ghi đi qua repo (IndexedDB + outbox),
 * dùng chung công thức/validation với server (@cs/shared).
 */
import {
  allocationIndex,
  attendanceSheetSchema,
  drcDateAllowed,
  drcMeasurementSchema,
  pcCode,
  plotLotSchema,
  generatedNoteSchema,
  latexSlipSchema,
  nextDeliveryCode,
  nextGeneratedCode,
  nextTripNo,
  workerSchema,
  workReportSchema,
  type AttendanceSheet,
  type DrcMeasurement,
  type GeneratedNote,
  type PlotLot,
  type LatexSlip,
  type Worker,
  type WorkReport,
} from '@cs/shared';
import { stripMeta, type LocalOp } from '@cs/sync-engine';
import { z } from 'zod';
import type { NoteRow, SlipRow, WorkerRow } from '../lib/hooks';
import { repo, tb } from '../lib/services';

export class ValidationError extends Error {}

function check<T>(schema: z.ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new ValidationError(r.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ');
  return r.data;
}

// ---------------------------------------------------------------- Nhân công
export async function saveWorker(w: Worker) {
  const data = check(workerSchema, w);
  const all = (await tb.worker.toArray()) as unknown as Worker[];
  if (all.some((x) => x.id !== data.id && x.code.toLowerCase() === data.code.toLowerCase())) throw new ValidationError('Mã nhân viên đã tồn tại');
  if (all.some((x) => x.id !== data.id && x.teamCode === data.teamCode && Number(x.pc) === Number(data.pc))) throw new ValidationError('Số phần cây đã tồn tại trong tổ');
  await repo.save('worker', data);
}
export const deleteWorker = (id: string) => repo.remove('worker', id);

// ---------------------------------------------------------------- Danh mục số phần cây (mockup V21)
const newId = () => crypto.randomUUID();
type Op = Parameters<typeof repo.apply>[0][number];
const pcOf = (team: string, pc: number, existing: WorkerRow[]) => existing.find((w) => w.teamCode === team && Number(w.pc) === pc);
function workerData(w: WorkerRow | undefined, team: string, pc: number, lots: PlotLot[]): Worker {
  const base = w ? (stripMeta(w) as unknown as Worker) : ({ id: newId(), companyCode: team.startsWith('BR') ? 'BR' : 'TN', citizenId: '', personnelNumber: '', nameKhmer: '', nameLatin: '', responsibleGroup: '', tappingRegime: '' } as Worker);
  return check(workerSchema, { ...base, teamCode: team, pc, code: w?.code || pcCode(team, pc), lots });
}

/**
 * Lưu một dòng lô (mockup: mỗi lô một dòng). Một số phần cây = (tổ, số phần cạo); nếu đổi tổ/số phần cạo
 * thì dòng lô được chuyển sang số phần cây đích; số phần cây không còn dòng lô nào thì bị xóa khỏi danh mục.
 */
export async function savePlotRow(input: { team: string; pc: number; lot: PlotLot; from?: { workerId: string } }) {
  const lot = check(plotLotSchema, input.lot);
  if (!input.team || !(input.pc > 0) || !Number.isInteger(input.pc)) throw new ValidationError('Tổ và Số phần cạo là bắt buộc');
  const all = (await tb.worker.toArray()) as WorkerRow[];
  const ops: Op[] = [];
  const source = input.from ? all.find((w) => w.id === input.from!.workerId) : undefined;
  const target = pcOf(input.team, input.pc, all);
  if (source && target && source.id === target.id) {
    const lots = source.lots.some((l) => l.id === lot.id) ? source.lots.map((l) => (l.id === lot.id ? lot : l)) : [...source.lots, lot];
    ops.push({ entity: 'worker', op: 'upsert', data: workerData(source, input.team, input.pc, lots) });
  } else {
    if (source) {
      const rest = source.lots.filter((l) => l.id !== lot.id);
      ops.push(rest.length ? { entity: 'worker', op: 'upsert', data: workerData(source, source.teamCode, source.pc, rest) } : { entity: 'worker', op: 'delete', id: source.id });
    }
    ops.push({ entity: 'worker', op: 'upsert', data: workerData(target, input.team, input.pc, [...(target?.lots ?? []), lot]) });
  }
  await repo.apply(ops);
}

/** Xóa một dòng lô; số phần cây hết dòng lô thì bị xóa (lotId rỗng = xóa cả số phần cây). */
export async function deletePlotRow(workerId: string, lotId?: string) {
  const w = (await tb.worker.get(workerId)) as WorkerRow | undefined;
  if (!w) return;
  const rest = lotId ? w.lots.filter((l) => l.id !== lotId) : [];
  if (rest.length) await repo.save('worker', workerData(w, w.teamCode, w.pc, rest));
  else await repo.remove('worker', w.id);
}

export interface ImportedPlot {
  team: string;
  pc: number;
  lot: Omit<PlotLot, 'id'>;
}
/** Import MASTER_DATA: danh mục của các tổ có trong file được THAY THẾ bằng dữ liệu trong file (giữ ID số phần cây cũ nếu trùng tổ + số phần cạo). */
export async function importPlots(rows: ImportedPlot[]) {
  const all = (await tb.worker.toArray()) as WorkerRow[];
  const teams = new Set(rows.map((r) => r.team));
  const grouped = new Map<string, { team: string; pc: number; lots: PlotLot[] }>();
  for (const r of rows) {
    const k = `${r.team}|${r.pc}`;
    const g = grouped.get(k) ?? { team: r.team, pc: r.pc, lots: [] };
    g.lots.push(check(plotLotSchema, { id: newId(), ...r.lot }));
    grouped.set(k, g);
  }
  const ops: Op[] = [];
  // Xóa trước, tạo/sửa sau (server kiểm tra trùng số phần cây trong tổ theo thứ tự mutation)
  for (const w of all) if (teams.has(w.teamCode) && !grouped.has(`${w.teamCode}|${w.pc}`)) ops.push({ entity: 'worker', op: 'delete', id: w.id });
  for (const g of grouped.values()) ops.push({ entity: 'worker', op: 'upsert', data: workerData(pcOf(g.team, g.pc, all), g.team, g.pc, g.lots) });
  await repo.apply(ops);
  return { lots: rows.length, pcs: grouped.size, teams: [...teams] };
}

// ---------------------------------------------------------------- Phiếu đo DRC
export async function saveDrc(d: DrcMeasurement, role: string, today: string, original?: DrcMeasurement) {
  const data = check(drcMeasurementSchema, d);
  if ((original && !drcDateAllowed(original.measureDate, role, today)) || !drcDateAllowed(data.measureDate, role, today)) {
    throw new ValidationError('Không được sửa phiếu ngoài thời hạn: KHĐT chỉ trong hôm nay, Admin trong 5 ngày gần nhất.');
  }
  await repo.save('drc_measurement', data);
}

// ---------------------------------------------------------------- Báo công
export async function saveWorkReport(r: WorkReport) {
  const data = check(workReportSchema, r);
  await repo.save('work_report', data);
}
export const deleteWorkReport = (id: string) => repo.remove('work_report', id);

// ---------------------------------------------------------------- Chốt công
export async function saveAttendance(s: AttendanceSheet) {
  await repo.save('attendance_sheet', check(attendanceSheetSchema, s));
}

// ---------------------------------------------------------------- Sổ mủ
/** Gợi ý ID phiếu & mã chuyến từ dữ liệu trên máy (số tạm — server cấp số chính thức khi đồng bộ). */
export async function proposeSlipNumbers(team: string, date: string, vehicleCode: string | null, excludeId?: string) {
  const slips = (await tb.latex_slip.toArray()) as SlipRow[];
  const notes = (await tb.generated_note.toArray()) as NoteRow[];
  const code = nextDeliveryCode(slips.filter((s) => s.id !== excludeId).map((s) => s.deliveryCode), team, date);
  const trips = [
    ...slips.filter((s) => s.id !== excludeId).map((s) => ({ date: s.slipDate, vehicleCode: s.vehicleCode, tripNo: s.tripNo })),
    ...notes.map((n) => ({ date: n.noteDate, vehicleCode: n.vehicleCode, tripNo: n.tripNo })),
  ];
  return { code, tripNo: nextTripNo(trips, date, vehicleCode) };
}

export async function nextTripFor(date: string, vehicleCode: string | null, excludeId?: string) {
  return (await proposeSlipNumbers('X', date, vehicleCode, excludeId)).tripNo;
}

/** KL đã ghép (phiếu phát sinh trên máy) theo dòng sổ mủ. */
export async function localAllocations(excludeNoteId?: string) {
  const notes = (await tb.generated_note.toArray()) as NoteRow[];
  return allocationIndex(notes.filter((n) => n.id !== excludeNoteId).flatMap((n) => n.lines.map((l) => ({ ...l }))));
}

export async function saveSlip(slip: LatexSlip, existing?: SlipRow) {
  const data = check(latexSlipSchema, slip);
  if (existing) {
    // Cùng quy tắc với server: không làm KL nhỏ hơn phần đã ghép, không đổi sang có xe khi đã ghép
    const { byLine } = await localAllocations();
    const allocated = existing.lines.filter((l) => (byLine.get(l.id) ?? 0) > 0);
    if (allocated.length) {
      if (data.vehicleCode) throw new ValidationError('Phiếu đã ghép một phần vào phiếu phát sinh nên không thể đổi sang có xe');
      for (const old of allocated) {
        const line = data.lines.find((l) => l.id === old.id);
        const kg = byLine.get(old.id)!;
        if (!line || line.workerId !== old.workerId || line.garden !== old.garden) throw new ValidationError('Không thể xóa hoặc đổi số phần cây/vườn của dòng đã ghép vào phiếu phát sinh');
        if (line.kl100 + 0.001 < kg) throw new ValidationError(`KL100 vườn ${line.garden} không được nhỏ hơn phần đã ghép (${kg} kg)`);
      }
    }
  }
  await repo.save('latex_slip', data);
}

/**
 * Xóa phiếu sổ mủ: bỏ phần mủ của phiếu khỏi các phiếu phát sinh, phiếu phát sinh rỗng bị xóa.
 * - Phiếu phát sinh chưa lên server: sửa/xóa mutation cục bộ.
 * - Phiếu đã lên server: chỉ cập nhật cục bộ (server tự xử lý dây chuyền khi nhận lệnh xóa phiếu nguồn).
 */
export async function deleteSlip(id: string) {
  const notes = (await tb.generated_note.toArray()) as NoteRow[];
  const ops: LocalOp[] = [];
  for (const n of notes) {
    if (!n.lines.some((l) => l.sourceSlipId === id)) continue;
    const lines = n.lines.filter((l) => l.sourceSlipId !== id);
    const pendingLocal = n._version === 0 || n._status === 'pending' || n._status === 'local_only';
    if (pendingLocal) ops.push(lines.length ? { entity: 'generated_note', op: 'upsert', data: { ...stripMeta(n), lines } } : { entity: 'generated_note', op: 'delete', id: n.id });
    else ops.push({ entity: 'generated_note', op: 'local', id: n.id, data: lines.length ? { ...stripMeta(n), lines } : null });
  }
  ops.push({ entity: 'latex_slip', op: 'delete', id });
  await repo.apply(ops);
}

// ---------------------------------------------------------------- Phiếu phát sinh
export async function proposeGeneratedNumbers(team: string, date: string, vehicleCode: string) {
  const notes = (await tb.generated_note.toArray()) as NoteRow[];
  const code = nextGeneratedCode(notes.map((n) => n.code), team, date);
  return { code, tripNo: await nextTripFor(date, vehicleCode) };
}

export async function saveGeneratedNote(note: GeneratedNote) {
  const data = check(generatedNoteSchema, note);
  const { byLine } = await localAllocations(data.id);
  const slips = new Map(((await tb.latex_slip.toArray()) as SlipRow[]).map((s) => [s.id, s]));
  for (const l of data.lines) {
    const s = slips.get(l.sourceSlipId);
    const src = s?.lines.find((x) => x.id === l.sourceLineId);
    if (!s || !src) throw new ValidationError('Dòng mủ nguồn không tồn tại');
    if (s.vehicleCode) throw new ValidationError(`Phiếu ${s.deliveryCode} không còn chờ xe`);
    const remain = src.kl100 - (byLine.get(src.id) ?? 0);
    if (l.kl100 > remain + 0.001) throw new ValidationError(`KL phân bổ vượt quá KL còn lại của phiếu ${s.deliveryCode} vườn ${src.garden}`);
  }
  await repo.save('generated_note', data);
}
export const deleteGeneratedNote = (id: string) => repo.remove('generated_note', id);
