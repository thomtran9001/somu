import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatDateVN, formatNumber, GARDENS, localISO, round2, waitingRows } from '@cs/shared';
import { GARDEN_BG, GardenTag, PageHeader, Stat } from '../components/ui';
import { useAuth, useNotes, useSlips, useWorkers, type AttendanceRow } from '../lib/hooks';
import { tb } from '../lib/services';

/** Q12: Dashboard tính từ dữ liệu thật trên máy (mockup để số cứng). */
export default function Dashboard() {
  const auth = useAuth();
  const [date, setDate] = useState(localISO());
  const workers = useWorkers();
  const slips = useSlips();
  const notes = useNotes();
  const sheets = useLiveQuery(() => tb.attendance_sheet.where('workDate').equals(date).toArray() as Promise<AttendanceRow[]>, [date]);

  const d = useMemo(() => {
    const totalPc = (workers ?? []).length;
    const daySlips = (slips ?? []).filter((s) => s.slipDate === date);
    const byGarden = Object.fromEntries(GARDENS.map((g) => [g, { kl100: 0, kl85: 0 }]));
    let kl100 = 0;
    let kl85 = 0;
    for (const s of daySlips)
      for (const l of s.lines) {
        kl100 += l.kl100;
        kl85 += l.kl85;
        byGarden[l.garden].kl100 += l.kl100;
        byGarden[l.garden].kl85 += l.kl85;
      }
    const waiting = waitingRows(slips ?? [], (notes ?? []).flatMap((n) => n.lines));
    const working = new Set((sheets ?? []).filter((s) => s.workType === 'main').flatMap((s) => s.workerIds));
    const deliveries = daySlips.filter((s) => s.vehicleCode).length + (notes ?? []).filter((n) => n.noteDate === date).length;
    return { totalPc, kl100: round2(kl100), kl85: round2(kl85), byGarden, waitingKg: round2(waiting.reduce((a, r) => a + r.remain, 0)), waitingN: waiting.length, working: working.size, deliveries };
  }, [workers, slips, notes, sheets, date]);

  return (
    <div>
      <PageHeader
        title="Tổng quan"
        sub={`${auth.isAdmin ? 'Tất cả tổ' : `Tổ ${auth.teamCode}`} · ngày ${formatDateVN(date)}`}
        actions={<input type="date" className="input w-44" value={date} onChange={(e) => setDate(e.target.value || localISO())} />}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Tổng số PC" value={d.totalPc} sub="Theo Khai báo số phần cây" />
        <Stat label="Lát cạo chính (đã chốt)" value={d.working} sub={`/${d.totalPc} phần cây`} />
        <Stat label="KL100 trong ngày (kg)" value={formatNumber(d.kl100)} sub={`KL85: ${formatNumber(d.kl85)}`} />
        <Stat label="Mủ chờ xe (kg)" value={formatNumber(d.waitingKg)} sub={`${d.waitingN} dòng · ${d.deliveries} phiếu giao nhận hôm nay`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-3 font-extrabold text-brand-dark">Sản lượng theo vườn</h2>
          <div className="space-y-2">
            {GARDENS.map((g) => {
              const v = d.byGarden[g];
              const pct = d.kl100 ? (v.kl100 / d.kl100) * 100 : 0;
              return (
                <div key={g} className="flex items-center gap-3">
                  <GardenTag g={g} />
                  <div className="h-3 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <div className={`h-full ${GARDEN_BG[g]}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="w-40 text-right text-sm tabular-nums">
                    {formatNumber(v.kl100)} / <span className="text-muted">{formatNumber(v.kl85)}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 text-xs text-muted">KL100 / KL85 (kg)</div>
        </div>
        <div className="card">
          <h2 className="mb-3 font-extrabold text-brand-dark">Lối tắt</h2>
          <div className="grid grid-cols-2 gap-2">
            {auth.can('work_reports.write') && <Link className="btn-soft" to="/work-reports">+ Báo công</Link>}
            {auth.can('attendance.write') && <Link className="btn-soft" to="/attendance">Chốt công</Link>}
            {auth.can('latex.write') && <Link className="btn-soft" to="/weighing">Nhập sổ mủ</Link>}
            {auth.can('latex.write') && <Link className="btn-soft" to="/waiting">Mủ chờ xe</Link>}
            {auth.can('reports.read') && <Link className="btn-soft" to="/reports/production-daily">BC sản lượng</Link>}
            <Link className="btn-soft" to="/sync">Đồng bộ</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
