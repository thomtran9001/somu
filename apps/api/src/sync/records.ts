/**
 * Nạp aggregate từ DB theo lô và chuyển thành SyncRecord (định dạng payload dùng chung với client).
 */
import { inArray, sql } from 'drizzle-orm';
import { tables as t, type Database } from '@cs/database';
import type { SyncEntity, SyncRecord } from '@cs/shared';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Db = Database | Tx;

interface Meta {
  id: string;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
  deletedAt: string | null;
}
/** Thông tin aggregate đầy đủ (kèm tổ để kiểm tra phạm vi). */
export interface Loaded {
  meta: Meta;
  teamCode: string | null;
  data: Record<string, unknown>;
}

const meta = (r: Meta): Meta => ({ id: r.id, version: r.version, updatedAt: r.updatedAt, updatedBy: r.updatedBy, deletedAt: r.deletedAt });

async function loadWorkers(db: Db, ids: string[]) {
  const rows = await db.select().from(t.workers).where(inArray(t.workers.id, ids));
  return new Map<string, Loaded>(
    rows.map((r) => [
      r.id,
      {
        meta: meta(r),
        teamCode: r.teamCode,
        data: {
          id: r.id,
          companyCode: r.companyCode,
          citizenId: r.citizenId,
          personnelNumber: r.personnelNumber,
          code: r.code,
          teamCode: r.teamCode,
          pc: r.pc,
          nameKhmer: r.nameKhmer,
          nameLatin: r.nameLatin,
          responsibleGroup: r.responsibleGroup,
          tappingRegime: r.tappingRegime,
          lots: (r.lots as unknown[]) ?? [],
        },
      },
    ]),
  );
}

async function loadWorkReports(db: Db, ids: string[]) {
  const rows = await db.select().from(t.workReports).where(inArray(t.workReports.id, ids));
  return new Map<string, Loaded>(
    rows.map((r) => [
      r.id,
      {
        meta: meta(r),
        teamCode: r.teamCode,
        data: {
          id: r.id,
          teamCode: r.teamCode,
          reportDate: r.reportDate,
          mainGarden: r.mainGarden,
          increaseGarden: r.increaseGarden,
          peelGarden: r.peelGarden,
          stimulantGarden: r.stimulantGarden,
          totalPc: r.totalPc,
          pcNoWorker: r.pcNoWorker,
          absentPc: r.absentPc,
          crossPc: r.crossPc,
          reportedQty: r.reportedQty,
          condition: r.condition,
          restReason: r.restReason,
        },
      },
    ]),
  );
}

async function loadAttendance(db: Db, ids: string[]) {
  const rows = await db.select().from(t.attendanceSheets).where(inArray(t.attendanceSheets.id, ids));
  const entries = ids.length ? await db.select().from(t.attendanceEntries).where(inArray(t.attendanceEntries.sheetId, ids)) : [];
  const bySheet = new Map<string, string[]>();
  for (const e of entries) (bySheet.get(e.sheetId) ?? bySheet.set(e.sheetId, []).get(e.sheetId)!).push(e.workerId);
  return new Map<string, Loaded>(
    rows.map((r) => [
      r.id,
      {
        meta: meta(r),
        teamCode: r.teamCode,
        data: {
          id: r.id,
          teamCode: r.teamCode,
          workDate: r.workDate,
          workType: r.workType,
          garden: r.garden,
          condition: r.condition,
          note: r.note,
          closedAt: r.closedAt,
          workerIds: (bySheet.get(r.id) ?? []).sort(),
        },
      },
    ]),
  );
}

async function loadSlips(db: Db, ids: string[]) {
  const rows = await db.select().from(t.latexSlips).where(inArray(t.latexSlips.id, ids));
  const lines = ids.length ? await db.select().from(t.latexSlipLines).where(inArray(t.latexSlipLines.slipId, ids)).orderBy(t.latexSlipLines.lineNo) : [];
  const bySlip = new Map<string, typeof lines>();
  for (const l of lines) (bySlip.get(l.slipId) ?? bySlip.set(l.slipId, []).get(l.slipId)!).push(l);
  return new Map<string, Loaded>(
    rows.map((r) => [
      r.id,
      {
        meta: meta(r),
        teamCode: r.teamCode,
        data: {
          id: r.id,
          slipDate: r.slipDate,
          deliveryCode: r.deliveryCode,
          teamCode: r.teamCode,
          vehicleCode: r.vehicleCode,
          tripNo: r.tripNo,
          latexType: r.latexType,
          stimulant: r.stimulant,
          pefc: r.pefc,
          note: r.note,
          lines: (bySlip.get(r.id) ?? []).map((l) => ({
            id: l.id,
            workerId: l.workerId,
            garden: l.garden,
            weights: (l.weights as unknown as (string | number)[]).map(Number),
            kl100: Number(l.kl100),
            kl85: Number(l.kl85),
            basketCount: l.basketCount,
            note: l.note,
          })),
        },
      },
    ]),
  );
}

async function loadNotes(db: Db, ids: string[]) {
  const rows = await db.select().from(t.generatedNotes).where(inArray(t.generatedNotes.id, ids));
  const lines = ids.length ? await db.select().from(t.generatedNoteLines).where(inArray(t.generatedNoteLines.noteId, ids)).orderBy(t.generatedNoteLines.lineNo) : [];
  const byNote = new Map<string, typeof lines>();
  for (const l of lines) (byNote.get(l.noteId) ?? byNote.set(l.noteId, []).get(l.noteId)!).push(l);
  return new Map<string, Loaded>(
    rows.map((r) => [
      r.id,
      {
        meta: meta(r),
        teamCode: r.teamCode,
        data: {
          id: r.id,
          code: r.code,
          noteDate: r.noteDate,
          vehicleCode: r.vehicleCode,
          tripNo: r.tripNo,
          teamCode: r.teamCode,
          lines: (byNote.get(r.id) ?? []).map((l) => ({
            id: l.id,
            sourceSlipId: l.sourceSlipId,
            sourceLineId: l.sourceLineId,
            workerId: l.workerId,
            garden: l.garden,
            kl100: Number(l.kl100),
            kl85: Number(l.kl85),
          })),
        },
      },
    ]),
  );
}

/** Phiếu đo DRC không thuộc phạm vi tổ: chỉ tài khoản xem mọi tổ (Admin, KHĐT) nhận được. */
export const DRC_MARK = '__drc__';
async function loadDrc(db: Db, ids: string[]) {
  const rows = await db.select().from(t.drcMeasurements).where(inArray(t.drcMeasurements.id, ids));
  return new Map<string, Loaded>(
    rows.map((r) => [
      r.id,
      {
        meta: meta(r),
        teamCode: DRC_MARK,
        data: {
          id: r.id,
          measureDate: r.measureDate,
          sample: r.sample,
          deliveryKind: r.deliveryKind,
          deliveryId: r.deliveryId,
          location: r.location,
          latexType: r.latexType,
          method: r.method,
          m1: Number(r.m1),
          m2: Number(r.m2),
          percent: Number(r.percent),
          note: r.note,
          attempt: r.attempt,
        },
      },
    ]),
  );
}

export const loaders: Record<SyncEntity, (db: Db, ids: string[]) => Promise<Map<string, Loaded>>> = {
  worker: loadWorkers,
  work_report: loadWorkReports,
  attendance_sheet: loadAttendance,
  latex_slip: loadSlips,
  generated_note: loadNotes,
  drc_measurement: loadDrc,
};

export async function loadOne(db: Db, entity: SyncEntity, id: string): Promise<Loaded | null> {
  return (await loaders[entity](db, [id])).get(id) ?? null;
}

export function toRecord(entity: SyncEntity, l: Loaded, visible = true): SyncRecord {
  return {
    entity,
    id: l.meta.id,
    version: l.meta.version,
    updatedAt: l.meta.updatedAt,
    updatedBy: l.meta.updatedBy,
    deletedAt: l.meta.deletedAt,
    data: l.meta.deletedAt || !visible ? null : l.data,
  };
}

/** Ghi nhật ký thay đổi phục vụ PULL. team null = phiếu "Tất cả tổ". */
export const ALL_TEAMS_MARK = '__all__';
export async function logChange(db: Db, entity: SyncEntity, entityId: string, teams: Array<string | null>) {
  const codes = [...new Set(teams.map((x) => x ?? ALL_TEAMS_MARK))];
  await db.insert(t.syncChanges).values({ entity, entityId, teamCodes: codes });
}

export async function lockRow(db: Db, table: string, id: string) {
  await db.execute(sql`SELECT 1 FROM ${sql.identifier(table)} WHERE id = ${id} FOR UPDATE`);
}
