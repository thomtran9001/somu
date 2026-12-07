/** Xuất/nhập Excel (chạy hoàn toàn trên máy, dùng được khi offline). exceljs được tải động. */
export type Cell = string | number | boolean | null | undefined;

export async function exportXlsx(filename: string, sheets: Array<{ name: string; header: string[]; rows: Cell[][]; title?: string }>) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cổng Siêm Riệp';
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    if (s.title) {
      ws.addRow([s.title]).font = { bold: true, size: 13 };
      ws.addRow([]);
    }
    const head = ws.addRow(s.header);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F6B45' } };
      c.alignment = { vertical: 'middle', wrapText: true };
    });
    for (const r of s.rows) ws.addRow(r.map((v) => (v === undefined ? null : v)));
    s.header.forEach((h, i) => {
      const len = Math.max(h.length, ...s.rows.slice(0, 300).map((r) => String(r[i] ?? '').length));
      ws.getColumn(i + 1).width = Math.min(45, Math.max(8, len + 2));
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Đọc sheet đầu tiên -> mảng object theo dòng tiêu đề (dòng đầu tiên có dữ liệu). */
export async function readXlsx(file: File): Promise<Array<Record<string, string>>> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  let header: string[] | null = null;
  const out: Array<Record<string, string>> = [];
  ws.eachRow((row) => {
    const vals = (row.values as unknown[]).slice(1).map(cellText);
    if (!header) {
      if (vals.some((v) => v)) header = vals.map((v) => v.trim());
      return;
    }
    if (!vals.some((v) => v)) return;
    const o: Record<string, string> = {};
    header.forEach((h, i) => (o[h] = (vals[i] ?? '').trim()));
    out.push(o);
  });
  return out;
}

/**
 * Đọc dữ liệu thô (mảng dòng × ô) của file .xlsx (ưu tiên sheet MASTER_DATA như mockup) hoặc .csv/.tsv/.txt.
 */
export async function readRows(file: File): Promise<string[][]> {
  // Nhận diện .xlsx theo nội dung (file zip bắt đầu bằng "PK"), không chỉ theo đuôi tên file
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  if (!isZip && !/\.xlsx$/i.test(file.name)) return parseDelimited(await file.text());
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const ws = wb.worksheets.find((w) => norm(w.name) === 'master data') ?? wb.worksheets.find((w) => norm(w.name).includes('master')) ?? wb.worksheets[0];
  if (!ws) throw new Error('File Excel không có sheet');
  const out: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    out[n - 1] = (row.values as unknown[]).slice(1).map(cellText);
  });
  return Array.from(out, (r) => r ?? []);
}

/** CSV/TSV có dấu ngoặc kép (mockup parseDelimited): tự nhận dấu phân cách tab, ; hoặc , theo dòng đầu. */
export function parseDelimited(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const d = ['\t', ';', ','].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === d) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as { text?: string; result?: unknown; richText?: Array<{ text: string }> };
    if (o.richText) return o.richText.map((x) => x.text).join('');
    if (o.text != null) return String(o.text);
    if (o.result != null) return String(o.result);
  }
  return String(v);
}
