import { Fragment, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { compareTeam, daysInMonth, GARDENS, localISO, WORK_TYPE_LABEL, WORK_TYPE_SHORT, WORK_TYPES, type Garden, type WorkType } from '@cs/shared';
import { Empty, Field, PageHeader } from '../components/ui';
import { exportXlsx } from '../lib/excel';
import { teamShort, useAuth, useReference, useWorkers, type AttendanceRow, type WorkerRow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { tb } from '../lib/services';

export default function AttendanceMonth() {
  const t = useT();
  const auth = useAuth();
  const ref = useReference();
  const [month, setMonth] = useState(localISO().slice(0, 7));
  const [team, setTeam] = useState(auth.isAdmin ? '' : (auth.teamCode ?? ''));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const days = useMemo(() => daysInMonth(month), [month]);
  const workers = useWorkers(team || null);
  const sheets = useLiveQuery(
    () => tb.attendance_sheet.where('workDate').between(`${month}-01`, `${month}-31`, true, true).toArray() as Promise<AttendanceRow[]>,
    [month],
  );

  const data = useMemo(() => {
    // cell[workerId][date][workType] = garden
    const cell = new Map<string, Map<string, Partial<Record<WorkType, Garden>>>>();
    for (const s of sheets ?? [])
      for (const id of s.workerIds) {
        const m = cell.get(id) ?? new Map();
        const c = m.get(s.workDate) ?? {};
        c[s.workType] = s.garden;
        m.set(s.workDate, c);
        cell.set(id, m);
      }
    const named = (workers ?? []).slice().sort((a, b) => compareTeam(a.teamCode, b.teamCode) || a.pc - b.pc);
    const teams = new Map<string, WorkerRow[]>();
    for (const w of named) teams.set(w.teamCode, [...(teams.get(w.teamCode) ?? []), w]);
    const strokes = (w: WorkerRow) => {
      const g: Record<Garden, number> = { A: 0, B: 0, C: 0, D: 0 };
      for (const c of cell.get(w.id)?.values() ?? []) for (const wt of WORK_TYPES) if (c[wt]) g[c[wt]!]++;
      return g;
    };
    return { cell, teams: [...teams.entries()].sort(([a], [b]) => compareTeam(a, b)), strokes };
  }, [sheets, workers]);

  const countDay = (ws: WorkerRow[], date: string, wt: WorkType) => ws.filter((w) => data.cell.get(w.id)?.get(date)?.[wt]).length;
  const allWorkers = data.teams.flatMap(([, ws]) => ws);
  const sumStrokes = (ws: WorkerRow[]) => {
    const g: Record<Garden, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (const w of ws) {
      const s = data.strokes(w);
      for (const k of GARDENS) g[k] += s[k];
    }
    return g;
  };

  async function doExport() {
    const header = ['Tổ', 'Số phần cây', 'Chế độ cạo', ...days.flatMap((d) => WORK_TYPES.map((wt) => `${d.label} ${WORK_TYPE_SHORT[wt]}`)), ...GARDENS.map((g) => `Nhát ${g}`), 'Tổng số nhát'];
    const rows = allWorkers.map((w) => {
      const s = data.strokes(w);
      return [teamShort(w.teamCode), w.pc, w.tappingRegime, ...days.flatMap((d) => WORK_TYPES.map((wt) => data.cell.get(w.id)?.get(d.iso)?.[wt] ?? '')), ...GARDENS.map((g) => s[g]), GARDENS.reduce((a, g) => a + s[g], 0)];
    });
    await exportXlsx(`bc-cham-cong-${month}${team ? `-to-${team}` : ''}.xlsx`, [{ name: `Chấm công ${month}`, title: `BÁO CÁO CHẤM CÔNG THÁNG ${month.slice(5)}/${month.slice(0, 4)}`, header, rows }]);
  }

  return (
    <div>
      <PageHeader title="BC chấm công tháng" actions={<button className="btn-ghost" onClick={() => void doExport()}>{t('Export Excel')}</button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        <Field label={t('Tháng')}>
          <input type="month" className="input w-44" value={month} onChange={(e) => setMonth(e.target.value || localISO().slice(0, 7))} />
        </Field>
        {auth.isAdmin && (
          <Field label={t('Tổ')}>
            <select className="select w-36" value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value="">{t('Tất cả tổ')}</option>
              {ref.teams.map((x) => <option key={x.code} value={x.code}>{t('Tổ')} {x.code}</option>)}
            </select>
          </Field>
        )}
      </div>
      <p className="mb-2 text-xs text-muted">Ký hiệu: {WORK_TYPES.map((wt) => `${WORK_TYPE_SHORT[wt]} = ${t(WORK_TYPE_LABEL[wt])}`).join(' · ')}; ô hiển thị vườn đã cạo.</p>
      <div className="table-wrap">
        <table className="tbl text-xs [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5">
          <thead>
            <tr>
              <th rowSpan={2} className="sticky left-0 z-10">{t('Tổ')} / Số phần cây</th>
              <th rowSpan={2}>{t('Chế độ cạo')}</th>
              {days.map((d) => <th key={d.iso} colSpan={3} className={`text-center ${d.sun ? '!bg-[#fdecea]' : ''}`}>{d.label}</th>)}
              <th colSpan={4} className="text-center">Số nhát cạo</th>
              <th rowSpan={2}>Tổng số nhát</th>
            </tr>
            <tr>
              {days.map((d) => WORK_TYPES.map((wt) => <th key={d.iso + wt} className={`text-center ${d.sun ? '!bg-[#fdecea]' : ''}`}>{WORK_TYPE_SHORT[wt]}</th>))}
              {GARDENS.map((g) => <th key={g} className="text-center">{g}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.teams.map(([code, ws]) => {
              const open = !collapsed.has(code);
              const ts = sumStrokes(ws);
              return (
                <Fragment key={code}>
                  <tr className="bg-soft font-extrabold">
                    <td className="sticky left-0 bg-soft">
                      <button className="font-extrabold text-brand" onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(code)) n.delete(code); else n.add(code); return n; })}>
                        {open ? '▾' : '▸'} {t('Tổ')} {teamShort(code)}
                      </button>
                    </td>
                    <td>{ws.length} PC</td>
                    {days.map((d) => WORK_TYPES.map((wt) => <td key={d.iso + wt} className="text-center">{countDay(ws, d.iso, wt) || ''}</td>))}
                    {GARDENS.map((g) => <td key={g} className="text-center">{ts[g]}</td>)}
                    <td className="text-center">{GARDENS.reduce((a, g) => a + ts[g], 0)}</td>
                  </tr>
                  {open &&
                    ws.map((w) => {
                      const s = data.strokes(w);
                      return (
                        <tr key={w.id}>
                          <td className="sticky left-0 bg-white font-bold">{w.pc}</td>
                          <td>{w.tappingRegime}</td>
                          {days.map((d) => WORK_TYPES.map((wt) => <td key={d.iso + wt} className={`text-center font-bold ${d.sun ? 'bg-[#fff6f5]' : ''}`}>{data.cell.get(w.id)?.get(d.iso)?.[wt] ?? ''}</td>))}
                          {GARDENS.map((g) => <td key={g} className="text-center">{s[g] || ''}</td>)}
                          <td className="text-center font-bold">{GARDENS.reduce((a, g) => a + s[g], 0) || ''}</td>
                        </tr>
                      );
                    })}
                </Fragment>
              );
            })}
            {allWorkers.length > 0 && (() => {
              const ts = sumStrokes(allWorkers);
              return (
                <tr className="bg-[#f6f8f7] font-extrabold">
                  <td className="sticky left-0 bg-[#f6f8f7]" colSpan={2}>{t('Tổng')}</td>
                  {days.map((d) => WORK_TYPES.map((wt) => <td key={d.iso + wt} className="text-center">{countDay(allWorkers, d.iso, wt) || ''}</td>))}
                  {GARDENS.map((g) => <td key={g} className="text-center">{ts[g]}</td>)}
                  <td className="text-center">{GARDENS.reduce((a, g) => a + ts[g], 0)}</td>
                </tr>
              );
            })()}
          </tbody>
        </table>
        {workers && !allWorkers.length && <Empty>Chưa có công nhân trong tổ đã chọn</Empty>}
      </div>
    </div>
  );
}
