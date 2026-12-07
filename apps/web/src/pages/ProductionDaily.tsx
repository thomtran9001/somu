/**
 * BC sản lượng ngày (mockup V21): mỗi dòng = 1 số phần cây của tổ;
 * cột "Vườn - Khối lượng các sọt" liệt kê các sọt đã cân theo từng vườn.
 */
import { useMemo, useState } from 'react';
import { compareTeam, formatDateVN, formatNumber, localISO, round2 } from '@cs/shared';
import { Empty, Field, PageHeader } from '../components/ui';
import { exportXlsx } from '../lib/excel';
import { teamShort, useAuth, useReference, useSlips, useWorkers } from '../lib/hooks';
import { useT } from '../lib/i18n';

export default function ProductionDaily() {
  const t = useT();
  const auth = useAuth();
  const ref = useReference();
  const [date, setDate] = useState(localISO());
  const [team, setTeam] = useState(auth.isAdmin ? '' : (auth.teamCode ?? ''));
  const [filter, setFilter] = useState<'all' | 'missing' | 'has'>('all');
  const workers = useWorkers(team || null);
  const slips = useSlips();

  const rows = useMemo(() => {
    const by = new Map<string, Array<{ garden: string; weights: number[]; kl100: number; kl85: number }>>();
    for (const s of slips ?? []) {
      if (s.slipDate !== date) continue;
      for (const l of s.lines) by.set(l.workerId, [...(by.get(l.workerId) ?? []), { garden: l.garden, weights: l.weights, kl100: l.kl100, kl85: l.kl85 }]);
    }
    return (workers ?? [])
      .slice()
      .sort((a, b) => compareTeam(a.teamCode, b.teamCode) || a.pc - b.pc)
      .map((w) => {
        const items = by.get(w.id) ?? [];
        const gardens = new Map<string, number[]>();
        for (const i of items) gardens.set(i.garden, [...(gardens.get(i.garden) ?? []), ...i.weights]);
        return {
          w,
          has: items.length > 0,
          gardens: [...gardens.entries()].sort(([a], [b]) => a.localeCompare(b)),
          kl100: round2(items.reduce((a, x) => a + x.kl100, 0)),
          kl85: round2(items.reduce((a, x) => a + x.kl85, 0)),
        };
      })
      .filter((r) => filter === 'all' || (filter === 'has' ? r.has : !r.has));
  }, [workers, slips, date, filter]);

  const sum100 = round2(rows.reduce((a, r) => a + r.kl100, 0));
  const sum85 = round2(rows.reduce((a, r) => a + r.kl85, 0));
  const gardenText = (g: Array<[string, number[]]>) => g.map(([garden, ws]) => `${garden}: ${ws.join(';')}`).join('\n');

  async function doExport() {
    await exportXlsx(`bc-san-luong-${date}${team ? `-to-${team}` : ''}.xlsx`, [
      {
        name: 'BC sản lượng',
        title: `BÁO CÁO SẢN LƯỢNG NGÀY ${formatDateVN(date)}${team ? ` — Tổ ${teamShort(team)}` : ''}`,
        header: ['Tổ', 'Số phần cây', 'Vườn - Khối lượng các sọt', 'Tổng KL100', 'Tổng KL85', 'Trạng thái'],
        rows: [
          ...rows.map((r) => [teamShort(r.w.teamCode), r.w.pc, gardenText(r.gardens), r.kl100, r.kl85, r.has ? 'Có sản lượng' : 'Chưa có trong sổ mủ']),
          ['Tổng', '', '', sum100, sum85, ''],
        ],
      },
    ]);
  }

  return (
    <div>
      <PageHeader
        title="Báo cáo sản lượng"
        sub={`Ngày ${formatDateVN(date)} · KL100 ${formatNumber(sum100)} · KL85 ${formatNumber(sum85)}`}
        actions={
          <button className="btn-ghost" onClick={() => void doExport()}>
            {t('Export Excel')}
          </button>
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <Field label={t('Ngày')}>
          <input type="date" className="input w-44" value={date} onChange={(e) => setDate(e.target.value || localISO())} />
        </Field>
        {auth.isAdmin && (
          <Field label={t('Tổ')}>
            <select className="select w-36" value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value="">{t('Tất cả tổ')}</option>
              {ref.teams.map((x) => (
                <option key={x.code} value={x.code}>
                  {t('Tổ')} {x.code}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Bộ lọc">
          <select className="select w-52" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Tất cả phần cây</option>
            <option value="missing">{t('Chưa có trong sổ mủ')}</option>
            <option value="has">{t('Có sản lượng')}</option>
          </select>
        </Field>
      </div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Tổ · Số phần cây</th>
              <th>Vườn - Khối lượng các sọt</th>
              <th className="text-right">{t('Tổng KL100')}</th>
              <th className="text-right">{t('Tổng KL85')}</th>
              <th>{t('Trạng thái')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.w.id}>
                <td className="font-bold whitespace-nowrap">
                  Tổ {teamShort(r.w.teamCode)} · PC {r.w.pc}
                </td>
                <td className="text-sm">
                  {r.gardens.length
                    ? r.gardens.map(([g, ws]) => (
                        <div key={g} className="break-words">
                          <b>{g}</b>: {ws.join('; ')}
                        </div>
                      ))
                    : '—'}
                </td>
                <td className="text-right tabular-nums">{formatNumber(r.kl100)}</td>
                <td className="text-right font-bold text-brand tabular-nums">{formatNumber(r.kl85)}</td>
                <td>{r.has ? <span className="badge-done">{t('Có sản lượng')}</span> : <span className="badge-missing">{t('Chưa có trong sổ mủ')}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {workers && !rows.length && <Empty>Không có phần cây theo bộ lọc.</Empty>}
      </div>
    </div>
  );
}
