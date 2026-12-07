/**
 * Import/Export danh mục số phần cây theo sheet MASTER_DATA (mockup V21).
 * Cột Mã nhân viên, tên công nhân, CCCD, ngày sinh trong file được bỏ qua.
 */
import { GARDENS, normTeam, type Garden } from '@cs/shared';
import type { ImportedPlot } from '../data/domain';

/** Bỏ dấu, chữ thường, chỉ giữ chữ/số (mockup norm). */
export const normHeader = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const HEAD: Record<string, string[]> = {
  pc: ['so phan cao', 'so phan cay', 'so pc'],
  team: ['to nguon', 'to'],
  garden: ['vuon cao', 'vuon'],
  lotId: ['id lo', 'ma lo'],
  lotName: ['ten lo'],
  age: ['tuoi cao'],
  trees: ['so cay cao'],
  rows: ['tu hang hang', 'tu hang den hang'],
  mode: ['che do cao'],
  note: ['ghi chu'],
};

/** Thứ tự cột khi Export (giống mockup). */
export const EXPORT_HEADER = ['Số phần cạo', 'Chế độ cạo', 'Tổ (nguồn)', 'Vườn cạo', 'ID Lô', 'Tên Lô', 'Tuổi cạo', 'Số cây cạo', 'Từ hàng - hàng', 'Ghi chú'];

const toInt = (v: string) => {
  const s = v.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** Tìm dòng tiêu đề trong 20 dòng đầu (cần cột "Số phần cạo" và "Tổ (nguồn)"), trả các dòng lô hợp lệ. */
export function rowsToPlots(rows: string[][]): { plots: ImportedPlot[]; skipped: string[] } {
  let hi = -1;
  let cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 20) && hi < 0; i++) {
    const names = (rows[i] ?? []).map(normHeader);
    const c: Record<string, number> = {};
    for (const [key, aliases] of Object.entries(HEAD)) {
      for (const a of aliases) {
        const k = names.indexOf(a);
        if (k >= 0) {
          c[key] = k;
          break;
        }
      }
    }
    if (c.pc !== undefined && c.team !== undefined) {
      hi = i;
      cols = c;
    }
  }
  if (hi < 0) throw new Error('Không tìm thấy dòng tiêu đề có cột "Số phần cạo" và "Tổ (nguồn)"');
  const get = (r: string[], key: string) => (cols[key] === undefined ? '' : String(r[cols[key]] ?? '').trim());
  const plots: ImportedPlot[] = [];
  const skipped: string[] = [];
  rows.slice(hi + 1).forEach((r, i) => {
    const team = normTeam(get(r, 'team'));
    const pcText = get(r, 'pc');
    if (!team && !pcText) return; // dòng trống
    const pc = Number(pcText);
    if (!team || !Number.isInteger(pc) || pc < 1) {
      skipped.push(`Dòng ${hi + i + 2}: thiếu Tổ hoặc Số phần cạo không hợp lệ`);
      return;
    }
    const g = get(r, 'garden').toUpperCase();
    plots.push({
      team,
      pc,
      lot: {
        garden: (GARDENS as readonly string[]).includes(g) ? (g as Garden) : null,
        lotId: get(r, 'lotId'),
        lotName: get(r, 'lotName'),
        age: toInt(get(r, 'age')),
        trees: toInt(get(r, 'trees')),
        rows: get(r, 'rows'),
        mode: get(r, 'mode'),
        note: get(r, 'note'),
      },
    });
  });
  return { plots, skipped };
}
