import { useEffect, useMemo, useState } from 'react';
import { allocationIndex, distributeAllocation, formatDateVN, formatNumber, GARDENS, kl85, localISO, round2, waitingPcRows, waitingRows, type GeneratedNote, type WaitingPcRow, type WaitingRow } from '@cs/shared';
import { proposeGeneratedNumbers, saveGeneratedNote } from '../data/domain';
import { Empty, errMsg, Field, GardenTag, Modal, PageHeader } from '../components/ui';
import { teamShort, useAuth, useNotes, useSlips, useWorkers } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { useToast } from '../lib/toast';
import { VehicleSelect } from './Weighing';

export default function Waiting() {
  const t = useT();
  const auth = useAuth();
  const slips = useSlips();
  const notes = useNotes();
  const workers = useWorkers();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(localISO());
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);

  const allocLines = useMemo(() => (notes ?? []).flatMap((n) => n.lines), [notes]);
  // modal tạo phiếu vẫn ghép theo (phiếu nguồn × vườn)
  const all = useMemo(() => waitingRows(slips ?? [], allocLines), [slips, allocLines]);
  const wmap = useMemo(() => new Map((workers ?? []).map((w) => [w.id, w])), [workers]);
  // bảng hiển thị gộp theo (ngày, tổ, số phần cây) như mockup V21
  const pcRows = useMemo(() => waitingPcRows(slips ?? [], allocLines, (id) => wmap.get(id)), [slips, allocLines, wmap]);
  const rows = useMemo(() => pcRows.filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!status || r.status === status)), [pcRows, from, to, status]);
  const groups = useMemo(() => {
    const m = new Map<string, WaitingPcRow[]>();
    for (const r of [...rows].sort((a, b) => b.date.localeCompare(a.date))) m.set(r.date, [...(m.get(r.date) ?? []), r]);
    return [...m.entries()];
  }, [rows]);

  return (
    <div>
      <PageHeader
        title="Mủ chờ xe"
        sub="Mủ của các phiếu sổ mủ 'Không có xe' còn khối lượng chưa ghép, theo từng số phần cây"
        actions={
          auth.can('delivery.generate') && (
            <button className="btn-primary" disabled={!all.length} onClick={() => setCreating(true)}>
              {t('+ Tạo phiếu ghép xe phát sinh')}
            </button>
          )
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <Field label={t('Từ ngày')}>
          <input type="date" className="input w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t('Đến ngày')}>
          <input type="date" className="input w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label={t('Trạng thái')}>
          <select className="select w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('Tất cả trạng thái')}</option>
            <option value="Chưa ghép">{t('Chưa ghép')}</option>
            <option value="Ghép một phần">{t('Ghép một phần')}</option>
          </select>
        </Field>
      </div>
      <div className="space-y-4">
        {groups.map(([date, rs]) => (
          <div key={date} className="table-wrap">
            <div className="bg-soft px-3 py-2 text-sm font-extrabold text-brand-dark">
              Ngày {formatDateVN(date)} · Còn chờ KL100 {formatNumber(round2(rs.reduce((a, r) => a + r.remain, 0)))} kg · KL85 {formatNumber(round2(rs.reduce((a, r) => a + r.remain85, 0)))} kg
            </div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('Số phần cây')}</th>
                  <th>{t('Tổ')}</th>
                  <th>Vườn còn chờ (KL100 / KL85, kg)</th>
                  <th className="text-right">KL100 còn chờ</th>
                  <th className="text-right">KL85 còn chờ</th>
                  <th className="text-right">KL100 đã phân bổ</th>
                  <th>{t('Phiếu nguồn')}</th>
                  <th>{t('Trạng thái')}</th>
                </tr>
              </thead>
              <tbody>
                {rs.map((r) => (
                  <tr key={`${r.date}|${r.teamCode}|${r.workerId}`}>
                    <td className="font-bold">{r.pc ?? '(đã xóa)'}</td>
                    <td>{teamShort(r.teamCode)}</td>
                    <td className="whitespace-nowrap">
                      {GARDENS.filter((g) => r.gardens[g]).map((g) => (
                        <span key={g} className="mr-2 inline-flex items-center gap-1">
                          <GardenTag g={g} />
                          <span className="tabular-nums">
                            {formatNumber(r.gardens[g]!.remain)} / {formatNumber(r.gardens[g]!.remain85)}
                          </span>
                        </span>
                      ))}
                    </td>
                    <td className="text-right font-bold tabular-nums">{formatNumber(r.remain)}</td>
                    <td className="text-right font-bold text-brand tabular-nums">{formatNumber(r.remain85)}</td>
                    <td className="text-right tabular-nums">{formatNumber(r.allocated)}</td>
                    <td className="text-xs">{r.sourceCodes.join(', ')}</td>
                    <td><span className={r.status === 'Chưa ghép' ? 'badge-wait' : 'badge-partial'}>{t(r.status)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {slips && !groups.length && <div className="table-wrap"><Empty>Không có mủ chờ xe</Empty></div>}
      </div>
      {creating && <GenerateModal rows={all} onClose={() => setCreating(false)} />}
    </div>
  );
}

function GenerateModal({ rows, onClose }: { rows: WaitingRow[]; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const notes = useNotes();
  const date = localISO(); // Ngày tạo phiếu = hôm nay
  const [vehicle, setVehicle] = useState<string | null>(null);
  const [tripNo, setTripNo] = useState<number | null>(null);
  const [picked, setPicked] = useState<Map<string, string>>(new Map()); // key -> KL nhập (chuỗi)
  const [order, setOrder] = useState<string[]>([]); // thứ tự chọn (tổ của dòng chọn đầu tiên)
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keyOf = (r: WaitingRow) => `${r.slip.id}|${r.garden}`;

  useEffect(() => {
    if (!vehicle) return setTripNo(null);
    void proposeGeneratedNumbers('X', date, vehicle).then((n) => setTripNo(n.tripNo));
  }, [vehicle, date, notes]);

  const selected = rows.filter((r) => picked.has(keyOf(r)));
  const totalKg = round2(selected.reduce((a, r) => a + (Number(picked.get(keyOf(r))) || 0), 0));

  function toggle(r: WaitingRow) {
    const k = keyOf(r);
    const m = new Map(picked);
    if (m.has(k)) {
      m.delete(k);
      setOrder((o) => o.filter((x) => x !== k));
    } else {
      m.set(k, String(r.remain));
      setOrder((o) => [...o, k]);
    }
    setPicked(m);
  }

  async function submit() {
    setErr(null);
    if (!vehicle) return setErr('Vui lòng chọn mã xe');
    if (!selected.length) return setErr('Vui lòng chọn ít nhất một dòng mủ chờ xe');
    setBusy(true);
    try {
      const already = allocationIndex((notes ?? []).flatMap((n) => n.lines)).byLine;
      const lines: GeneratedNote['lines'] = [];
      for (const r of selected) {
        const kg = Number(picked.get(keyOf(r)));
        if (!(kg > 0) || kg > r.remain + 0.0001) throw new Error(`Phiếu ${r.slip.deliveryCode} vườn ${r.garden}: KL chọn phải > 0 và ≤ ${formatNumber(r.remain)}`);
        for (const a of distributeAllocation(r.slip, r.garden, kg, already)) {
          lines.push({ id: crypto.randomUUID(), ...a });
          already.set(a.sourceLineId, round2((already.get(a.sourceLineId) ?? 0) + a.kl100));
        }
      }
      const first = rows.find((r) => keyOf(r) === order.find((k) => picked.has(k)))!;
      const nums = await proposeGeneratedNumbers(first.slip.teamCode, date, vehicle);
      await saveGeneratedNote({ id: crypto.randomUUID(), code: nums.code, noteDate: date, vehicleCode: vehicle, tripNo: nums.tripNo, teamCode: first.slip.teamCode, lines });
      toast(`Đã tạo phiếu phát sinh ${nums.code}`);
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Tạo phiếu ghép xe phát sinh')}
      footer={
        <>
          <div className="mr-auto self-center text-sm">
            Đã chọn <b>{selected.length}</b> dòng · KL100 <b>{formatNumber(totalKg)}</b> · KL85 <b>{formatNumber(kl85(totalKg))}</b>
          </div>
          <button className="btn-ghost" onClick={onClose}>
            {t('Hủy')}
          </button>
          <button className="btn-primary" disabled={busy} onClick={() => void submit()}>
            {t('Tạo phiếu giao nhận')}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3">
        <Field label="Ngày tạo phiếu">
          <input className="input" value={formatDateVN(date)} readOnly />
        </Field>
        <Field asLabel label={`${t('Mã xe')} *`}>
          <VehicleSelect value={vehicle} onChange={setVehicle} allowNone={false} />
        </Field>
        <Field label={`${t('Mã chuyến')} (tự tính)`}>
          <input className="input font-bold" value={tripNo ?? ''} readOnly />
        </Field>
      </div>
      <div className="table-wrap mt-4">
        <table className="tbl">
          <thead>
            <tr>
              <th />
              <th>{t('Phiếu nguồn')}</th>
              <th>{t('Tổ')}</th>
              <th>{t('Loại mủ')}</th>
              <th>KT</th>
              <th>PEFC</th>
              <th>{t('Vườn')}</th>
              <th className="text-right">{t('KL còn lại')}</th>
              <th>KL100 chọn</th>
              <th className="text-right">KL85</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = keyOf(r);
              const on = picked.has(k);
              const v = picked.get(k) ?? '';
              return (
                <tr key={k} className={on ? 'bg-soft' : ''}>
                  <td>
                    <input type="checkbox" className="h-5 w-5 accent-brand" checked={on} onChange={() => toggle(r)} aria-label={`Chọn ${r.slip.deliveryCode} ${r.garden}`} />
                  </td>
                  <td className="font-bold whitespace-nowrap">
                    {r.slip.deliveryCode}
                    <div className="text-xs font-normal text-muted">{formatDateVN(r.slip.slipDate)}</div>
                  </td>
                  <td>{teamShort(r.slip.teamCode)}</td>
                  <td>{r.slip.latexType}</td>
                  <td>{t(r.slip.stimulant ? 'Có' : 'Không')}</td>
                  <td>{t(r.slip.pefc ? 'Có' : 'Không')}</td>
                  <td><GardenTag g={r.garden} /></td>
                  <td className="text-right tabular-nums">{formatNumber(r.remain)}</td>
                  <td>
                    <input
                      className="input w-28"
                      inputMode="decimal"
                      disabled={!on}
                      value={v}
                      onChange={(e) => setPicked(new Map(picked).set(k, e.target.value.replace(',', '.')))}
                      aria-invalid={on && !(Number(v) > 0 && Number(v) <= r.remain)}
                    />
                  </td>
                  <td className="text-right tabular-nums">{on ? formatNumber(kl85(Number(v) || 0)) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {err && <div className="mt-3 rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
    </Modal>
  );
}
