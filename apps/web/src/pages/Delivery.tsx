import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatDateVN, formatNumber, gardenTotals, localISO, round2, type Garden } from '@cs/shared';
import { deleteGeneratedNote } from '../data/domain';
import { Empty, errMsg, GardenTag, PageHeader, SyncBadge, useConfirm } from '../components/ui';
import { teamShort, useAuth, useNotes, useSlips, useWorkerMap, type NoteRow, type SlipRow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { useToast } from '../lib/toast';

export interface DeliveryDoc {
  id: string;
  code: string;
  date: string;
  vehicleCode: string;
  tripNo: number;
  teamCode: string;
  generated: boolean;
  lines: Array<{ key: string; workerId: string; sourceCode: string; garden: Garden; kl100: number; kl85: number }>;
  sources: string[];
  row: SlipRow | NoteRow;
}

/** Phiếu giao nhận = phiếu sổ mủ có xe (phiếu thường, cùng ID) + phiếu phát sinh. */
export function useDeliveryDocs(): DeliveryDoc[] | undefined {
  const slips = useSlips();
  const notes = useNotes();
  return useMemo(() => {
    if (!slips || !notes) return undefined;
    const slipCode = new Map(slips.map((s) => [s.id, s.deliveryCode]));
    const regular: DeliveryDoc[] = slips
      .filter((s) => s.vehicleCode)
      .map((s) => ({
        id: s.id,
        code: s.deliveryCode,
        date: s.slipDate,
        vehicleCode: s.vehicleCode!,
        tripNo: s.tripNo,
        teamCode: s.teamCode,
        generated: false,
        lines: s.lines.map((l) => ({ key: l.id, workerId: l.workerId, sourceCode: s.deliveryCode, garden: l.garden, kl100: l.kl100, kl85: l.kl85 })),
        sources: [s.deliveryCode],
        row: s,
      }));
    const gen: DeliveryDoc[] = notes.map((n) => ({
      id: n.id,
      code: n.code,
      date: n.noteDate,
      vehicleCode: n.vehicleCode,
      tripNo: n.tripNo,
      teamCode: n.teamCode,
      generated: true,
      lines: n.lines.map((l) => ({ key: l.id, workerId: l.workerId, sourceCode: slipCode.get(l.sourceSlipId) ?? '?', garden: l.garden, kl100: l.kl100, kl85: l.kl85 })),
      sources: [...new Set(n.lines.map((l) => slipCode.get(l.sourceSlipId) ?? '?'))],
      row: n,
    }));
    return [...regular, ...gen].sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code));
  }, [slips, notes]);
}

const totals = (d: DeliveryDoc) => ({ kl100: round2(d.lines.reduce((a, l) => a + l.kl100, 0)), kl85: round2(d.lines.reduce((a, l) => a + l.kl85, 0)) });

export default function Delivery() {
  const { id } = useParams();
  const docs = useDeliveryDocs();
  if (id) {
    const doc = docs?.find((d) => d.id === id);
    if (!docs) return null;
    if (!doc) return <div className="card">Không tìm thấy phiếu giao nhận (có thể đã bị xóa). <Link className="font-bold text-brand" to="/delivery">← Danh sách</Link></div>;
    return <DeliveryDetail doc={doc} />;
  }
  return <DeliveryList docs={docs} />;
}

function DeliveryList({ docs }: { docs: DeliveryDoc[] | undefined }) {
  const t = useT();
  // mockup V21: lọc theo 1 ngày, mặc định hôm nay
  const [date, setDate] = useState(localISO());
  const [q, setQ] = useState('');
  const rows = (docs ?? []).filter((d) => d.date === date && (!q || d.code.toLowerCase().includes(q.toLowerCase()) || d.vehicleCode.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <PageHeader title="Phiếu giao nhận" sub={`${rows.length} phiếu`} />
      <div className="mb-3 flex flex-wrap gap-2">
        <input type="date" className="input w-40" value={date} onChange={(e) => setDate(e.target.value || localISO())} aria-label={t('Ngày')} />
        <button className="btn-ghost" onClick={() => setDate(localISO())}>
          Hôm nay
        </button>
        <input className="input max-w-xs flex-1" placeholder={`${t('Tìm kiếm')} (ID, mã xe)`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('ID phiếu')}</th>
              <th>{t('Ngày')}</th>
              <th>{t('Tổ')}</th>
              <th>{t('Mã xe')}</th>
              <th>{t('Mã chuyến')}</th>
              <th>{t('Vườn cây')}</th>
              <th className="text-right">{t('Tổng KL100')}</th>
              <th className="text-right">{t('Tổng KL85')}</th>
              <th>{t('Loại phiếu')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const tt = totals(d);
              return (
                <tr key={d.id}>
                  <td className="font-bold whitespace-nowrap">
                    {d.code} {d.row._version === 0 && <span className="badge-gray">số tạm</span>} <SyncBadge status={d.row._status} error={d.row._error} />
                  </td>
                  <td>{formatDateVN(d.date)}</td>
                  <td>{teamShort(d.teamCode)}</td>
                  <td>{d.vehicleCode}</td>
                  <td>{d.tripNo}</td>
                  <td className="whitespace-nowrap">
                    {[...new Set(d.lines.map((l) => l.garden))].sort().map((g) => (
                      <span key={g} className="mr-1">
                        <GardenTag g={g} />
                      </span>
                    ))}
                  </td>
                  <td className="text-right tabular-nums">{formatNumber(tt.kl100)}</td>
                  <td className="text-right font-bold text-brand tabular-nums">{formatNumber(tt.kl85)}</td>
                  <td>{d.generated ? <span className="badge-partial">{t('Phát sinh')}</span> : <span className="badge-done">Thường</span>}</td>
                  <td>
                    <Link className="btn-soft btn-sm" to={`/delivery/${d.id}`}>
                      {t('Xem / In')}
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {docs && !rows.length && <Empty>Không có phiếu giao nhận ngày {formatDateVN(date)}</Empty>}
      </div>
    </div>
  );
}

function DeliveryDetail({ doc }: { doc: DeliveryDoc }) {
  const t = useT();
  const nav = useNavigate();
  const auth = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const wmap = useWorkerMap();
  const tt = totals(doc);
  const byGarden = gardenTotals(doc.lines);

  async function remove() {
    if (!(await confirm({ message: `Xóa phiếu phát sinh ${doc.code}? Khối lượng sẽ trở lại Mủ chờ xe.`, danger: true, confirmText: t('Xóa') }))) return;
    try {
      await deleteGeneratedNote(doc.id);
      toast('Đã xóa phiếu phát sinh');
      nav('/delivery');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={() => nav(-1)}>
          {t('← Danh sách')}
        </button>
        <button className="btn-primary" onClick={() => window.print()}>
          {t('In / PDF')}
        </button>
        {doc.generated && auth.can('delivery.delete') && (
          <button className="btn-danger" onClick={() => void remove()}>
            {t('Xóa')}
          </button>
        )}
        <SyncBadge status={doc.row._status} error={doc.row._error} />
      </div>
      <div className="card print-area mx-auto max-w-3xl">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3">
          <img src="/logo.png" alt="" className="h-12" />
          <div className="text-right">
            <h1 className="text-xl font-extrabold text-brand-dark">PHIẾU GIAO NHẬN</h1>
            <div className="text-sm text-muted">{formatDateVN(doc.date)}</div>
          </div>
        </div>
        <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
          <Info k={t('ID phiếu')} v={doc.code + (doc.row._version === 0 ? ' (số tạm)' : '')} />
          <Info k={t('Ngày')} v={formatDateVN(doc.date)} />
          <Info k={t('Mã xe')} v={doc.vehicleCode} />
          <Info k={t('Loại phiếu')} v={doc.generated ? t('Phát sinh') : 'Thường'} />
          <Info k={t('Mã chuyến')} v={String(doc.tripNo)} />
          <Info k={t('Tổ')} v={teamShort(doc.teamCode)} />
          {doc.generated && <Info k={t('Phiếu nguồn')} v={doc.sources.join(', ')} />}
        </dl>
        <h2 className="mb-2 text-sm font-extrabold text-brand-dark">Tổng hợp theo vườn</h2>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('Vườn')}</th>
                <th className="text-right">KL100</th>
                <th className="text-right">KL85</th>
              </tr>
            </thead>
            <tbody>
              {byGarden.map((g) => (
                <tr key={g.garden}>
                  <td><GardenTag g={g.garden as Garden} /></td>
                  <td className="text-right tabular-nums">{formatNumber(g.kl100)}</td>
                  <td className="text-right tabular-nums">{formatNumber(g.kl85)}</td>
                </tr>
              ))}
              <tr className="font-extrabold">
                <td>{t('Tổng')}</td>
                <td className="text-right tabular-nums">{formatNumber(tt.kl100)}</td>
                <td className="text-right tabular-nums">{formatNumber(tt.kl85)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {doc.generated && (
          <>
            <h2 className="mt-4 mb-2 text-sm font-extrabold text-brand-dark">Chi tiết phiếu giao nhận</h2>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{t('Số phần cây')}</th>
                    <th>{t('Phiếu nguồn')}</th>
                    <th>{t('Vườn')}</th>
                    <th className="text-right">KL100</th>
                    <th className="text-right">KL85</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.lines.map((l) => {
                    const w = wmap.get(l.workerId);
                    return (
                      <tr key={l.key}>
                        <td className="font-bold">{w ? w.pc : '(đã xóa)'}</td>
                        <td>{l.sourceCode}</td>
                        <td><GardenTag g={l.garden} /></td>
                        <td className="text-right tabular-nums">{formatNumber(l.kl100)}</td>
                        <td className="text-right tabular-nums">{formatNumber(l.kl85)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted">{k}:</dt>
      <dd className="font-bold">{v}</dd>
    </div>
  );
}
