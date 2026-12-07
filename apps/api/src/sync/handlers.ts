/**
 * Áp dụng mutation cho từng aggregate. Mỗi handler chạy bên trong transaction của push
 * (đã giữ SYNC_WRITE_LOCK) và trả danh sách aggregate bị ảnh hưởng để ghi sync_changes.
 */
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { ZodType } from 'zod';
import { tables as t } from '@cs/database';
import {
  buildWorkerCode,
  drcDateAllowed,
  entitySchemas,
  inScope,
  kl85,
  nextDrcAttempt,
  primaryRole,
  quotaFor,
  QUOTA_KIND_LABEL,
  round2,
  WORK_TYPE_LABEL,
  type AttendanceSheet,
  type DrcMeasurement,
  type GeneratedNote,
  type LatexSlip,
  type Permission,
  type SyncEntity,
  type UserScope,
  type Worker,
  type WorkReport,
} from '@cs/shared';
import { BusinessError } from '../lib/errors';
import { dateInTz, loadSettings } from '../lib/settings';
import { resolveGeneratedCode, resolveSlipCode, resolveTripNo } from './numbering';
import { DRC_MARK, type Loaded, type Tx } from './records';

export interface ApplyCtx {
  tx: Tx;
  scope: UserScope;
  now: string;
  /** Thời điểm client tạo mutation (dùng để tính "hôm nay" khi phiếu được nhập offline rồi đồng bộ sau). */
  clientTs?: string;
  timeZone?: string;
}
export interface Affected {
  entity: SyncEntity;
  id: string;
  teams: Array<string | null>;
}

export interface Handler<P = any> {
  writePerm: Permission;
  deletePerm: Permission;
  schema: ZodType<P>;
  teamOf(p: P): string | null;
  /** id của bản ghi khác đang trùng khóa nghiệp vụ (để báo conflict duplicate_key). */
  duplicateOf?(tx: Tx, p: P, existing: Loaded | null): Promise<string | null>;
  upsert(ctx: ApplyCtx, p: P, existing: Loaded | null): Promise<Affected[]>;
  remove(ctx: ApplyCtx, existing: Loaded): Promise<Affected[]>;
}

/** Bản ghi mới hoặc đổi khóa (tổ/ngày/loại) thì mới tính vào giới hạn số phiếu/ngày; sửa phiếu cũ không bị chặn. */
function keyChanged(existing: Loaded | null, key: Record<string, unknown>): boolean {
  if (!existing || existing.meta.deletedAt) return true;
  return Object.entries(key).some(([k, v]) => existing.data[k] !== v);
}

const idList = (ids: string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
const nextVersion = (existing: Loaded | null) => (existing ? existing.meta.version + 1 : 1);
const EPS = 0.001;

async function assertWorkersInScope(tx: Tx, scope: UserScope, ids: string[], teamCode?: string | null) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { teamCode: string }>();
  const rows = await tx.select({ id: t.workers.id, teamCode: t.workers.teamCode, deletedAt: t.workers.deletedAt }).from(t.workers).where(inArray(t.workers.id, unique));
  const map = new Map(rows.map((r) => [r.id, r]));
  for (const id of unique) {
    const w = map.get(id);
    if (!w || w.deletedAt) throw new BusinessError('Số phần cây không tồn tại hoặc đã bị xóa');
    if (!inScope(scope, w.teamCode)) throw new BusinessError('Số phần cây không thuộc tổ của bạn');
    if (teamCode && w.teamCode !== teamCode) throw new BusinessError('Số phần cây không thuộc tổ đã chọn');
  }
  return map;
}

async function assertVehicle(tx: Tx, code: string | null) {
  if (!code) return;
  const [v] = await tx.select().from(t.vehicles).where(eq(t.vehicles.code, code));
  if (!v) throw new BusinessError(`Mã xe ${code} không tồn tại`);
}

async function softDelete(tx: Tx, table: any, existing: Loaded, ctx: ApplyCtx) {
  await tx
    .update(table)
    .set({ deletedAt: ctx.now, version: existing.meta.version + 1, updatedAt: ctx.now, updatedBy: ctx.scope.userId })
    .where(eq(table.id, existing.meta.id));
}

// =================================================================== Nhân công
const workerHandler: Handler<Worker> = {
  writePerm: 'workers.manage',
  deletePerm: 'workers.manage',
  schema: entitySchemas.worker as ZodType<Worker>,
  teamOf: (p) => p.teamCode,
  async upsert(ctx, p, existing) {
    const [team] = await ctx.tx.select().from(t.teams).where(eq(t.teams.code, p.teamCode));
    if (!team) throw new BusinessError(`Tổ ${p.teamCode} không tồn tại`);
    if (p.citizenId && p.personnelNumber) {
      const expected = buildWorkerCode(p.companyCode, p.citizenId, p.personnelNumber);
      if (expected && expected !== p.code) throw new BusinessError('Mã nhân viên không khớp Công ty - CCCD - Số thứ tự');
    }
    // Chế độ cạo của số phần cây = gộp chế độ cạo các dòng lô (mockup rebuildWorkforce)
    const modes = [...new Set(p.lots.map((l) => l.mode).filter(Boolean))].join(', ');
    const values = {
      companyCode: p.companyCode,
      citizenId: p.citizenId,
      personnelNumber: p.personnelNumber,
      code: p.code,
      teamCode: p.teamCode,
      pc: p.pc,
      nameKhmer: p.nameKhmer,
      nameLatin: p.nameLatin,
      responsibleGroup: p.responsibleGroup,
      tappingRegime: (p.lots.length ? modes : p.tappingRegime).slice(0, 60),
      lots: p.lots,
      version: nextVersion(existing),
      updatedAt: ctx.now,
      updatedBy: ctx.scope.userId,
      deletedAt: null,
    };
    if (existing) await ctx.tx.update(t.workers).set(values).where(eq(t.workers.id, p.id));
    else await ctx.tx.insert(t.workers).values({ id: p.id, ...values, createdAt: ctx.now, createdBy: ctx.scope.userId });
    return [{ entity: 'worker', id: p.id, teams: [existing?.teamCode ?? null, p.teamCode].filter((x) => x !== null) }];
  },
  async remove(ctx, existing) {
    await softDelete(ctx.tx, t.workers, existing, ctx);
    return [{ entity: 'worker', id: existing.meta.id, teams: [existing.teamCode] }];
  },
};

// =================================================================== Báo công
const workReportHandler: Handler<WorkReport> = {
  writePerm: 'work_reports.write',
  deletePerm: 'work_reports.delete',
  schema: entitySchemas.work_report as ZodType<WorkReport>,
  teamOf: (p) => p.teamCode,
  async duplicateOf(tx, p, existing) {
    if (!keyChanged(existing, { teamCode: p.teamCode, reportDate: p.reportDate })) return null;
    const others = await tx
      .select({ id: t.workReports.id })
      .from(t.workReports)
      .where(and(eq(t.workReports.teamCode, p.teamCode), eq(t.workReports.reportDate, p.reportDate), isNull(t.workReports.deletedAt), ne(t.workReports.id, p.id)));
    const q = quotaFor(await loadSettings(tx), p.teamCode, 'report');
    if (others.length < q) return null;
    // Giới hạn 1 phiếu: báo trùng để người dùng chọn ghi lên bản server; nhiều phiếu: từ chối như mockup
    if (q === 1) return others[0].id;
    throw new BusinessError(`Đã tạo đủ ${q} phiếu ${QUOTA_KIND_LABEL.report.toLowerCase()} trong ngày cho tổ ${p.teamCode}`);
  },
  async upsert(ctx, p, existing) {
    const values = {
      teamCode: p.teamCode,
      reportDate: p.reportDate,
      mainGarden: p.mainGarden,
      increaseGarden: p.increaseGarden,
      peelGarden: p.peelGarden,
      stimulantGarden: p.stimulantGarden,
      totalPc: p.totalPc,
      pcNoWorker: p.pcNoWorker,
      absentPc: p.absentPc,
      crossPc: p.crossPc,
      reportedQty: p.reportedQty,
      condition: p.condition,
      restReason: p.restReason,
      version: nextVersion(existing),
      updatedAt: ctx.now,
      updatedBy: ctx.scope.userId,
      deletedAt: null,
    };
    if (existing) await ctx.tx.update(t.workReports).set(values).where(eq(t.workReports.id, p.id));
    else await ctx.tx.insert(t.workReports).values({ id: p.id, ...values, createdAt: ctx.now, createdBy: ctx.scope.userId });
    return [{ entity: 'work_report', id: p.id, teams: [existing?.teamCode ?? null, p.teamCode] }];
  },
  async remove(ctx, existing) {
    await softDelete(ctx.tx, t.workReports, existing, ctx);
    return [{ entity: 'work_report', id: existing.meta.id, teams: [existing.teamCode] }];
  },
};

// =================================================================== Chốt công
const attendanceHandler: Handler<AttendanceSheet> = {
  writePerm: 'attendance.write',
  deletePerm: 'attendance.write',
  schema: entitySchemas.attendance_sheet as ZodType<AttendanceSheet>,
  teamOf: (p) => p.teamCode,
  async duplicateOf(tx, p, existing) {
    if (!keyChanged(existing, { teamCode: p.teamCode, workDate: p.workDate, workType: p.workType })) return null;
    const res = await tx.execute(sql`
      SELECT id FROM attendance_sheets
      WHERE work_date = ${p.workDate} AND work_type = ${p.workType} AND coalesce(team_code,'') = ${p.teamCode ?? ''}
        AND deleted_at IS NULL AND id <> ${p.id} ORDER BY created_at`);
    const others = res.rows as Array<{ id: string }>;
    const q = quotaFor(await loadSettings(tx), p.teamCode, p.workType);
    if (others.length < q) return null;
    if (q === 1) return others[0].id;
    throw new BusinessError(`Đã tạo đủ ${q} phiếu ${WORK_TYPE_LABEL[p.workType]} trong ngày cho tổ ${p.teamCode}`);
  },
  async upsert(ctx, p, existing) {
    await assertWorkersInScope(ctx.tx, ctx.scope, p.workerIds, p.teamCode);
    const values = {
      teamCode: p.teamCode,
      workDate: p.workDate,
      workType: p.workType,
      garden: p.garden,
      condition: p.condition,
      note: p.note,
      closedAt: p.closedAt,
      version: nextVersion(existing),
      updatedAt: ctx.now,
      updatedBy: ctx.scope.userId,
      deletedAt: null,
    };
    if (existing) await ctx.tx.update(t.attendanceSheets).set(values).where(eq(t.attendanceSheets.id, p.id));
    else await ctx.tx.insert(t.attendanceSheets).values({ id: p.id, ...values, createdAt: ctx.now, createdBy: ctx.scope.userId });
    await ctx.tx.delete(t.attendanceEntries).where(eq(t.attendanceEntries.sheetId, p.id));
    await ctx.tx.insert(t.attendanceEntries).values([...new Set(p.workerIds)].map((workerId) => ({ sheetId: p.id, workerId })));
    return [{ entity: 'attendance_sheet', id: p.id, teams: [existing?.teamCode ?? null, p.teamCode] }];
  },
  async remove(ctx, existing) {
    await softDelete(ctx.tx, t.attendanceSheets, existing, ctx);
    return [{ entity: 'attendance_sheet', id: existing.meta.id, teams: [existing.teamCode] }];
  },
};

// =================================================================== Sổ mủ
/** KL đã phân bổ (phiếu phát sinh còn hiệu lực) theo từng dòng của phiếu sổ mủ. */
async function allocationsBySourceLine(tx: Tx, slipIds: string[], excludeNoteId?: string) {
  if (!slipIds.length) return new Map<string, number>();
  const res = await tx.execute(sql`
    SELECT gl.source_line_id AS line_id, sum(gl.kl100)::float8 AS kg
    FROM generated_note_lines gl JOIN generated_delivery_notes n ON n.id = gl.note_id
    WHERE n.deleted_at IS NULL AND gl.source_slip_id IN (${idList(slipIds)})
      ${excludeNoteId ? sql`AND n.id <> ${excludeNoteId}` : sql``}
    GROUP BY gl.source_line_id`);
  return new Map(res.rows.map((r) => [(r as { line_id: string }).line_id, round2(Number((r as { kg: number }).kg))]));
}

const slipHandler: Handler<LatexSlip> = {
  writePerm: 'latex.write',
  deletePerm: 'latex.delete',
  schema: entitySchemas.latex_slip as ZodType<LatexSlip>,
  teamOf: (p) => p.teamCode,
  async upsert(ctx, p, existing) {
    const workers = await assertWorkersInScope(ctx.tx, ctx.scope, p.lines.map((l) => l.workerId));
    await assertVehicle(ctx.tx, p.vehicleCode);
    // Tổ của phiếu = tổ của công nhân dòng đầu (quy tắc mockup)
    const team = workers.get(p.lines[0].workerId)!.teamCode;
    if (!inScope(ctx.scope, team)) throw new BusinessError('Phiếu không thuộc tổ của bạn');

    // Kiểm tra với phần đã ghép vào phiếu phát sinh
    if (existing) {
      const alloc = await allocationsBySourceLine(ctx.tx, [p.id]);
      if (alloc.size) {
        if (p.vehicleCode) throw new BusinessError('Phiếu đã ghép một phần vào phiếu phát sinh nên không thể đổi sang có xe');
        for (const [lineId, kg] of alloc) {
          const line = p.lines.find((l) => l.id === lineId);
          const old = (existing.data.lines as LatexSlip['lines']).find((l) => l.id === lineId);
          if (!line || !old || line.workerId !== old.workerId || line.garden !== old.garden) {
            throw new BusinessError('Không thể xóa hoặc đổi số phần cây/vườn của dòng đã ghép vào phiếu phát sinh');
          }
          if (line.kl100 + EPS < kg) throw new BusinessError(`KL100 vườn ${line.garden} không được nhỏ hơn phần đã ghép (${kg} kg)`);
        }
      }
    }

    const oldData = existing?.data as LatexSlip | undefined;
    const sameKey = oldData && oldData.teamCode === team && oldData.slipDate === p.slipDate;
    const code = await resolveSlipCode(ctx.tx, p.id, p.deliveryCode, team, p.slipDate, sameKey ? oldData!.deliveryCode : undefined);
    const tripNo = await resolveTripNo(ctx.tx, p.id, p.tripNo, p.slipDate, p.vehicleCode);

    const values = {
      slipDate: p.slipDate,
      deliveryCode: code,
      teamCode: team,
      vehicleCode: p.vehicleCode,
      tripNo,
      latexType: p.latexType,
      stimulant: p.stimulant,
      pefc: p.pefc,
      note: p.note,
      version: nextVersion(existing),
      updatedAt: ctx.now,
      updatedBy: ctx.scope.userId,
      deletedAt: null,
    };
    if (existing) await ctx.tx.update(t.latexSlips).set(values).where(eq(t.latexSlips.id, p.id));
    else await ctx.tx.insert(t.latexSlips).values({ id: p.id, ...values, createdAt: ctx.now, createdBy: ctx.scope.userId });

    // Dòng chi tiết: giữ (update) dòng đang được phân bổ, thay mới các dòng còn lại
    const alloc = existing ? await allocationsBySourceLine(ctx.tx, [p.id]) : new Map<string, number>();
    const keep = [...alloc.keys()];
    if (existing) {
      await ctx.tx.delete(t.latexSlipLines).where(keep.length ? and(eq(t.latexSlipLines.slipId, p.id), sql`id NOT IN (${idList(keep)})`) : eq(t.latexSlipLines.slipId, p.id));
    }
    for (const [i, l] of p.lines.entries()) {
      const row = { slipId: p.id, lineNo: i + 1, workerId: l.workerId, garden: l.garden, weights: l.weights.map(String), kl100: String(l.kl100), kl85: String(kl85(l.kl100)), basketCount: l.weights.length, note: l.note };
      if (keep.includes(l.id)) await ctx.tx.update(t.latexSlipLines).set(row).where(eq(t.latexSlipLines.id, l.id));
      else await ctx.tx.insert(t.latexSlipLines).values({ id: l.id, ...row });
    }
    return [{ entity: 'latex_slip', id: p.id, teams: [existing?.teamCode ?? null, team] }];
  },
  async remove(ctx, existing) {
    const affected: Affected[] = [{ entity: 'latex_slip', id: existing.meta.id, teams: [existing.teamCode] }];
    // Bỏ phần mủ của phiếu này khỏi các phiếu phát sinh; phiếu phát sinh rỗng bị xóa (giữ logic mockup)
    const res = await ctx.tx.execute(sql`
      SELECT DISTINCT n.id, n.team_code, n.version FROM generated_note_lines gl JOIN generated_delivery_notes n ON n.id = gl.note_id
      WHERE gl.source_slip_id = ${existing.meta.id} AND n.deleted_at IS NULL`);
    await ctx.tx.delete(t.generatedNoteLines).where(eq(t.generatedNoteLines.sourceSlipId, existing.meta.id));
    for (const n of res.rows as Array<{ id: string; team_code: string; version: number }>) {
      const [{ c }] = (await ctx.tx.execute(sql`SELECT count(*)::int AS c FROM generated_note_lines WHERE note_id = ${n.id}`)).rows as Array<{ c: number }>;
      await ctx.tx
        .update(t.generatedNotes)
        .set({ version: n.version + 1, updatedAt: ctx.now, updatedBy: ctx.scope.userId, ...(c === 0 ? { deletedAt: ctx.now } : {}) })
        .where(eq(t.generatedNotes.id, n.id));
      affected.push({ entity: 'generated_note', id: n.id, teams: [n.team_code] });
    }
    await softDelete(ctx.tx, t.latexSlips, existing, ctx);
    return affected;
  },
};

// =================================================================== Phiếu phát sinh
const generatedHandler: Handler<GeneratedNote> = {
  writePerm: 'delivery.generate',
  deletePerm: 'delivery.delete',
  schema: entitySchemas.generated_note as ZodType<GeneratedNote>,
  teamOf: (p) => p.teamCode,
  async upsert(ctx, p, existing) {
    await assertVehicle(ctx.tx, p.vehicleCode);
    const slipIds = [...new Set(p.lines.map((l) => l.sourceSlipId))];
    const slips = await ctx.tx.select().from(t.latexSlips).where(inArray(t.latexSlips.id, slipIds));
    const slipMap = new Map(slips.map((s) => [s.id, s]));
    const lines = await ctx.tx.select().from(t.latexSlipLines).where(inArray(t.latexSlipLines.slipId, slipIds));
    const lineMap = new Map(lines.map((l) => [l.id, l]));
    const alloc = await allocationsBySourceLine(ctx.tx, slipIds, p.id);

    const thisNote = new Map<string, number>();
    for (const l of p.lines) {
      const s = slipMap.get(l.sourceSlipId);
      if (!s || s.deletedAt) throw new BusinessError('Phiếu nguồn không tồn tại hoặc đã bị xóa');
      if (s.vehicleCode) throw new BusinessError(`Phiếu ${s.deliveryCode} không còn ở trạng thái chờ xe`);
      if (!inScope(ctx.scope, s.teamCode)) throw new BusinessError('Phiếu nguồn không thuộc tổ của bạn');
      const src = lineMap.get(l.sourceLineId);
      if (!src || src.slipId !== s.id || src.garden !== l.garden || src.workerId !== l.workerId) throw new BusinessError('Dòng mủ nguồn không hợp lệ');
      thisNote.set(src.id, round2((thisNote.get(src.id) ?? 0) + l.kl100));
    }
    for (const [lineId, kg] of thisNote) {
      const src = lineMap.get(lineId)!;
      const remain = round2(Number(src.kl100) - (alloc.get(lineId) ?? 0));
      if (kg > remain + EPS) {
        const s = slipMap.get(src.slipId)!;
        throw new BusinessError(`KL phân bổ vượt quá KL còn lại của phiếu ${s.deliveryCode} vườn ${src.garden} (còn ${remain} kg). Có thể thiết bị khác vừa ghép phần mủ này.`);
      }
    }

    const team = slipMap.get(p.lines[0].sourceSlipId)!.teamCode;
    const oldData = existing?.data as GeneratedNote | undefined;
    const sameKey = oldData && oldData.teamCode === team && oldData.noteDate === p.noteDate;
    const code = await resolveGeneratedCode(ctx.tx, p.id, p.code, team, p.noteDate, sameKey ? oldData!.code : undefined);
    const tripNo = await resolveTripNo(ctx.tx, p.id, p.tripNo, p.noteDate, p.vehicleCode);
    const values = {
      code,
      noteDate: p.noteDate,
      vehicleCode: p.vehicleCode,
      tripNo,
      teamCode: team,
      version: nextVersion(existing),
      updatedAt: ctx.now,
      updatedBy: ctx.scope.userId,
      deletedAt: null,
    };
    if (existing) await ctx.tx.update(t.generatedNotes).set(values).where(eq(t.generatedNotes.id, p.id));
    else await ctx.tx.insert(t.generatedNotes).values({ id: p.id, ...values, createdAt: ctx.now, createdBy: ctx.scope.userId });
    await ctx.tx.delete(t.generatedNoteLines).where(eq(t.generatedNoteLines.noteId, p.id));
    await ctx.tx.insert(t.generatedNoteLines).values(
      p.lines.map((l, i) => ({
        id: l.id,
        noteId: p.id,
        lineNo: i + 1,
        sourceSlipId: l.sourceSlipId,
        sourceLineId: l.sourceLineId,
        workerId: l.workerId,
        garden: l.garden,
        kl100: String(round2(l.kl100)),
        kl85: String(kl85(l.kl100)),
      })),
    );
    // Phiếu nguồn không đổi dữ liệu, nhưng thiết bị khác cần tính lại "Mủ chờ xe" từ phiếu phát sinh — không cần log slip.
    return [{ entity: 'generated_note', id: p.id, teams: [existing?.teamCode ?? null, team] }];
  },
  async remove(ctx, existing) {
    // Xóa dòng phân bổ -> mủ quay lại "Mủ chờ xe"
    await ctx.tx.delete(t.generatedNoteLines).where(eq(t.generatedNoteLines.noteId, existing.meta.id));
    await softDelete(ctx.tx, t.generatedNotes, existing, ctx);
    return [{ entity: 'generated_note', id: existing.meta.id, teams: [existing.teamCode] }];
  },
};

// =================================================================== Phiếu đo DRC
/** "Hôm nay" của mutation: theo thời điểm client tạo (nếu hợp lý: không ở tương lai, không quá 7 ngày) — phiếu nhập offline vẫn đồng bộ được. */
function mutationToday(ctx: ApplyCtx): string {
  const now = Date.now();
  const c = ctx.clientTs ? Date.parse(ctx.clientTs) : NaN;
  const ref = Number.isFinite(c) && c <= now + 5 * 60_000 && c >= now - 7 * 86400_000 ? new Date(c) : new Date(now);
  return dateInTz(ref, ctx.timeZone ?? 'Asia/Phnom_Penh');
}
const DRC_WINDOW_MSG = 'Không được sửa phiếu ngoài thời hạn: KHĐT chỉ trong hôm nay, Admin trong 5 ngày gần nhất.';

const drcHandler: Handler<DrcMeasurement> = {
  writePerm: 'drc.write',
  deletePerm: 'drc.write',
  schema: entitySchemas.drc_measurement as ZodType<DrcMeasurement>,
  teamOf: () => DRC_MARK,
  async upsert(ctx, p, existing) {
    const role = primaryRole(ctx.scope);
    const today = mutationToday(ctx);
    if (!drcDateAllowed(p.measureDate, role, today)) throw new BusinessError(DRC_WINDOW_MSG);
    const old = existing && !existing.meta.deletedAt ? (existing.data as DrcMeasurement) : null;
    if (old && !drcDateAllowed(old.measureDate, role, today)) throw new BusinessError(DRC_WINDOW_MSG);

    const [team] = await ctx.tx.select().from(t.teams).where(eq(t.teams.code, p.sample));
    if (!team) throw new BusinessError('Chọn tổ trong danh sách mã mẫu');
    // ID phiếu giao nhận phải là phiếu có xe (sổ mủ) hoặc phiếu phát sinh của đúng ngày đo
    const doc =
      p.deliveryKind === 'slip'
        ? (await ctx.tx.select({ date: t.latexSlips.slipDate, vehicle: t.latexSlips.vehicleCode, deletedAt: t.latexSlips.deletedAt }).from(t.latexSlips).where(eq(t.latexSlips.id, p.deliveryId)))[0]
        : (await ctx.tx.select({ date: t.generatedNotes.noteDate, vehicle: t.generatedNotes.vehicleCode, deletedAt: t.generatedNotes.deletedAt }).from(t.generatedNotes).where(eq(t.generatedNotes.id, p.deliveryId)))[0];
    const retained = old && old.deliveryId === p.deliveryId && old.measureDate === p.measureDate;
    if (!doc || doc.deletedAt || !doc.vehicle || (doc.date !== p.measureDate && !retained)) throw new BusinessError('Chọn ID phiếu giao nhận đúng ngày đo');

    // Lần đo: server cấp khi tạo mới hoặc khi đổi nhóm (mã mẫu, phiếu, địa điểm, phương pháp, loại mủ)
    const sameGroup = old && old.sample === p.sample && old.deliveryId === p.deliveryId && old.location === p.location && old.method === p.method && old.latexType === p.latexType;
    let attempt = old?.attempt ?? 1;
    if (!sameGroup) {
      const rows = await ctx.tx
        .select({ id: t.drcMeasurements.id, sample: t.drcMeasurements.sample, deliveryId: t.drcMeasurements.deliveryId, location: t.drcMeasurements.location, method: t.drcMeasurements.method, latexType: t.drcMeasurements.latexType, attempt: t.drcMeasurements.attempt })
        .from(t.drcMeasurements)
        .where(and(eq(t.drcMeasurements.deliveryId, p.deliveryId), isNull(t.drcMeasurements.deletedAt)));
      attempt = nextDrcAttempt(rows.map((r) => ({ ...r, percent: null })), p, p.id);
    }
    const values = {
      measureDate: p.measureDate,
      sample: p.sample,
      deliveryKind: p.deliveryKind,
      deliveryId: p.deliveryId,
      location: p.location,
      latexType: p.latexType,
      method: p.method,
      m1: String(p.m1),
      m2: String(p.m2),
      percent: String(p.percent),
      note: p.note,
      attempt,
      version: nextVersion(existing),
      updatedAt: ctx.now,
      updatedBy: ctx.scope.userId,
      deletedAt: null,
    };
    if (existing) await ctx.tx.update(t.drcMeasurements).set(values).where(eq(t.drcMeasurements.id, p.id));
    else await ctx.tx.insert(t.drcMeasurements).values({ id: p.id, ...values, createdAt: ctx.now, createdBy: ctx.scope.userId });
    return [{ entity: 'drc_measurement', id: p.id, teams: [DRC_MARK] }];
  },
  async remove() {
    // Mockup không có chức năng xóa phiếu đo DRC
    throw new BusinessError('Không thể xóa phiếu đo DRC');
  },
};

export const handlers: Record<SyncEntity, Handler> = {
  worker: workerHandler,
  work_report: workReportHandler,
  attendance_sheet: attendanceHandler,
  latex_slip: slipHandler,
  generated_note: generatedHandler,
  drc_measurement: drcHandler,
};

export const tableName: Record<SyncEntity, string> = {
  worker: 'workers',
  work_report: 'work_reports',
  attendance_sheet: 'attendance_sheets',
  latex_slip: 'latex_slips',
  generated_note: 'generated_delivery_notes',
  drc_measurement: 'drc_measurements',
};
