import { Fragment, useMemo, useState } from 'react';
import { compareTeam, daysInMonth, formatNumber, GARDENS, localISO, round2, type Garden } from '@cs/shared';
import { Empty, Field, GardenTag, PageHeader } from '../components/ui';
import { exportXlsx } from '../lib/excel';
import { teamShort, useAuth, useReference, useSlips, useWorkers, type WorkerRow } from '../lib/hooks';
import { useT } from '../lib/i18n';

/** Giá trị = Σ KL85 từ Sổ mủ theo (công nhân, ngày, vườn); chỉ hiện cột (ngày, vườn) có số liệu. */
export default function ProductionMonth() {
  const t = useT();
  const auth = useAuth();
  const ref = useReference();
  const [month, setMonth] = useState(localISO().slice(0, 7));
  const [team, setTeam] = useState(auth.isAdmin ? '' : (auth.teamCode ?? ''));
  const workers = useWorkers(team || null);
  const slips = useSlips();

  const d = useMemo(() => {
    const val = new Map<string, number>(); // `${worker}|${date}|${garden}`
    const cols = new Set<string>(); // `${date}|${garden}`
    const wset = new Map((workers ?? []).map((w) => [w.id, w]));
    for (const s of slips ?? []) {
      if (!s.slipDate.startsWith(month)) continue;
      for (const l of s.lines) {
        if (!wset.has(l.workerId)) continue;
        const k = `${l.workerId}|${s.slipDate}|${l.garden}`;
        val.set(k, round2((val.get(k) ?? 0) + l.kl85));
        cols.add(`${s.slipDate}|${l.garden}`);
      }
    }
    const columns = daysInMonth(month).flatMap((day) => GARDENS.filter((g) => cols.has(`${day.iso}|${g}`)).map((g) => ({ iso: day.iso, label: day.label, sun: day.sun, g })));
    // hiển thị toàn bộ phần cây của tổ kể cả chưa có sản lượng (mockup V21)
    const named = (workers ?? []).slice().sort((a, b) => compareTeam(a.teamCode, b.teamCode) || a.pc - b.pc);
    const teams = new Map<string, WorkerRow[]>();
    for (const w of named) teams.set(w.teamCode, [...(teams.get(w.teamCode) ?? []), w]);
    return { val, columns, teams: [...teams.entries()].sort(([a], [b]) => compareTeam(a, b)), named };
  }, [slips, workers, month]);

  const get = (w: string, iso: string, g: Garden) => d.val.get(`${w}|${iso}|${g}`) ?? 0;
  const byGarden = (ws: WorkerRow[]) => {
    const r: Record<Garden, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (const w of ws) for (const c of d.columns) r[c.g] = round2(r[c.g] + get(w.id, c.iso, c.g));
    return r;
  };
  const colSum = (ws: WorkerRow[], iso: string, g: Garden) => round2(ws.reduce((a, w) => a + get(w.id, iso, g), 0));
  const total = (r: Record<Garden, number>) => round2(GARDENS.reduce((a, g) => a + r[g], 0));

  async function doExport() {
    const header = ['Tổ', 'Số phần cây', 'Chế độ cạo', ...d.columns.map((c) => `${c.label} ${c.g}`), ...GARDENS.map((g) => `Tổng ${g}`), 'Tổng sản lượng'];
    const rows = d.named.map((w) => {
      const r = byGarden([w]);
      return [teamShort(w.teamCode), w.pc, w.tappingRegime, ...d.columns.map((c) => get(w.id, c.iso, c.g) || null), ...GARDENS.map((g) => r[g]), total(r)];
    });
    const all = byGarden(d.named);
    rows.push(['Tổng', '', '', ...d.columns.map((c) => colSum(d.named, c.iso, c.g)), ...GARDENS.map((g) => all[g]), total(all)]);
    await exportXlsx(`bc-san-luong-thang-${month}${team ? `-to-${team}` : ''}.xlsx`, [{ name: `Sản lượng ${month}`, title: `BÁO CÁO SẢN LƯỢNG THÁNG ${month.slice(5)}/${month.slice(0, 4)} (KL85, kg)`, header, rows }]);
  }

  const all = byGarden(d.named);
  return (
    <div>
      <PageHeader title="BC sản lượng tháng" sub={`Σ KL85 (kg) · Tổng ${formatNumber(total(all))}`} actions={<button className="btn-ghost" onClick={() => void doExport()}>{t('Export Excel')}</button>} />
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
      <div className="table-wrap">
        <table className="tbl text-xs [&_td]:px-2 [&_td]:py-1.5">
          <thead>
            <tr>
              <th className="sticky left-0 z-10">{t('Tổ')} / Số phần cây</th>
              <th>{t('Chế độ cạo')}</th>
              {d.columns.map((c) => (
                <th key={c.iso + c.g} className={`text-center ${c.sun ? '!bg-[#fdecea]' : ''}`}>
                  {c.label}
                  <div className="mt-0.5"><GardenTag g={c.g} /></div>
                </th>
              ))}
              {GARDENS.map((g) => <th key={g} className="text-right">Tổng {g}</th>)}
              <th className="text-right">Tổng sản lượng</th>
            </tr>
          </thead>
          <tbody>
            {d.teams.map(([code, ws]) => {
              const tr = byGarden(ws);
              return (
                <Fragment key={code}>
                  <tr className="bg-soft font-extrabold">
                    <td className="sticky left-0 bg-soft">{t('Tổ')} {teamShort(code)}</td>
                    <td>{ws.length} PC</td>
                    {d.columns.map((c) => <td key={c.iso + c.g} className="text-right tabular-nums">{formatNumber(colSum(ws, c.iso, c.g)) || ''}</td>)}
                    {GARDENS.map((g) => <td key={g} className="text-right tabular-nums">{formatNumber(tr[g])}</td>)}
                    <td className="text-right tabular-nums">{formatNumber(total(tr))}</td>
                  </tr>
                  {ws.map((w) => {
                    const r = byGarden([w]);
                    return (
                      <tr key={w.id}>
                        <td className="sticky left-0 bg-white font-bold">{w.pc}</td>
                        <td className="whitespace-nowrap">{w.tappingRegime || '—'}</td>
                        {d.columns.map((c) => {
                          const v = get(w.id, c.iso, c.g);
                          return <td key={c.iso + c.g} className="text-right tabular-nums">{v ? formatNumber(v) : ''}</td>;
                        })}
                        {GARDENS.map((g) => <td key={g} className="text-right tabular-nums">{r[g] ? formatNumber(r[g]) : ''}</td>)}
                        <td className="text-right font-bold text-brand tabular-nums">{total(r) ? formatNumber(total(r)) : ''}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
            {d.named.length > 0 && (
              <tr className="bg-[#f6f8f7] font-extrabold">
                <td className="sticky left-0 bg-[#f6f8f7]" colSpan={2}>{t('Tổng')}</td>
                {d.columns.map((c) => <td key={c.iso + c.g} className="text-right tabular-nums">{formatNumber(colSum(d.named, c.iso, c.g))}</td>)}
                {GARDENS.map((g) => <td key={g} className="text-right tabular-nums">{formatNumber(all[g])}</td>)}
                <td className="text-right tabular-nums">{formatNumber(total(all))}</td>
              </tr>
            )}
          </tbody>
        </table>
        {workers && !d.named.length && <Empty>Chưa có công nhân trong tổ đã chọn</Empty>}
      </div>
    </div>
  );
}
