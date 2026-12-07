/**
 * Cấp số chính thức cho ID phiếu và mã chuyến.
 * Client offline đề xuất số tạm; server giữ số đề xuất nếu hợp lệ và chưa bị dùng, ngược lại cấp số kế tiếp.
 * Mọi lời gọi chạy bên trong transaction đang giữ SYNC_WRITE_LOCK nên không có race.
 */
import { sql } from 'drizzle-orm';
import { deliveryCode, deliveryPrefix, generatedCode, generatedPrefix, maxSeq } from '@cs/shared';
import type { Db } from './records';

async function codesLike(db: Db, table: 'latex_slips' | 'generated_delivery_notes', col: string, prefix: string): Promise<string[]> {
  const res = await db.execute(sql`SELECT ${sql.identifier(col)} AS code FROM ${sql.identifier(table)} WHERE ${sql.identifier(col)} LIKE ${prefix + '%'}`);
  return res.rows.map((r) => (r as { code: string }).code);
}

async function activeCodeOwner(db: Db, table: 'latex_slips' | 'generated_delivery_notes', col: string, code: string): Promise<string | null> {
  const res = await db.execute(sql`SELECT id FROM ${sql.identifier(table)} WHERE ${sql.identifier(col)} = ${code} AND deleted_at IS NULL LIMIT 1`);
  return (res.rows[0] as { id: string } | undefined)?.id ?? null;
}

export async function resolveSlipCode(db: Db, id: string, proposed: string, team: string, date: string, keep?: string): Promise<string> {
  const prefix = deliveryPrefix(team, date);
  if (keep && keep.startsWith(prefix)) return keep;
  if (proposed.startsWith(prefix) && /^\d{3,}$/.test(proposed.slice(prefix.length))) {
    const owner = await activeCodeOwner(db, 'latex_slips', 'delivery_code', proposed);
    if (!owner || owner === id) return proposed;
  }
  // Bao gồm cả mã của phiếu đã xóa để không tái sử dụng số cũ
  return deliveryCode(team, date, maxSeq(await codesLike(db, 'latex_slips', 'delivery_code', prefix), prefix) + 1);
}

export async function resolveGeneratedCode(db: Db, id: string, proposed: string, team: string, date: string, keep?: string): Promise<string> {
  const prefix = generatedPrefix(team, date);
  if (keep && keep.startsWith(prefix)) return keep;
  if (proposed.startsWith(prefix) && /^\d{3,}$/.test(proposed.slice(prefix.length))) {
    const owner = await activeCodeOwner(db, 'generated_delivery_notes', 'code', proposed);
    if (!owner || owner === id) return proposed;
  }
  return generatedCode(team, date, maxSeq(await codesLike(db, 'generated_delivery_notes', 'code', prefix), prefix) + 1);
}

/** Các mã chuyến đang dùng cho (ngày, xe) trên cả sổ mủ và phiếu phát sinh (Q6), trừ bản ghi `excludeId`. */
async function usedTrips(db: Db, date: string, vehicle: string | null, excludeId: string): Promise<number[]> {
  const res = await db.execute(sql`
    SELECT trip_no FROM latex_slips WHERE deleted_at IS NULL AND slip_date = ${date} AND vehicle_code IS NOT DISTINCT FROM ${vehicle} AND id <> ${excludeId}
    UNION ALL
    SELECT trip_no FROM generated_delivery_notes WHERE deleted_at IS NULL AND note_date = ${date} AND vehicle_code IS NOT DISTINCT FROM ${vehicle} AND id <> ${excludeId}`);
  return res.rows.map((r) => Number((r as { trip_no: number }).trip_no));
}

export async function resolveTripNo(db: Db, id: string, proposed: number, date: string, vehicle: string | null): Promise<number> {
  const used = await usedTrips(db, date, vehicle, id);
  if (proposed >= 1 && !used.includes(proposed)) return proposed;
  return (used.length ? Math.max(...used) : 0) + 1;
}
