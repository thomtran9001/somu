import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { computeWeightLine, formatDateVN, formatNumber, GARDENS, NO_VEHICLE_OPTION_LABEL, pcInRange, pcRangeText, LATEX_TYPE_LABEL, LATEX_TYPES, localISO, parseWeights, round2, type Garden, type LatexSlip, type LatexSlipLine, type LatexType } from '@cs/shared';
import { stripMeta } from '@cs/sync-engine';
import { deleteSlip, localAllocations, nextTripFor, proposeSlipNumbers, saveSlip } from '../data/domain';
import { Empty, errMsg, Field, GARDEN_BG, GardenTag, Modal, PageHeader, SyncBadge, useConfirm, YesNo } from '../components/ui';
import { pcLabel, teamShort, useAuth, useReference, useSlips, useWorkers, type SlipRow, type WorkerRow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { useToast } from '../lib/toast';

interface EntryRow {
  key: string;
  workerId: string;
  gardens: Garden[];
  weights: Partial<Record<Garden, string>>;
  note: string;
}
const newKey = () => crypto.randomUUID();
const workerLabel = (w: WorkerRow) => pcLabel(w);

/** Ô nhập khối lượng sọt + nút "; sọt" (bàn phím số trên điện thoại không có dấu ;). */
function WeightsInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const line = computeWeightLine(parseWeights(value));
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <div className="flex min-w-48 flex-1 gap-1">
        <input ref={ref} className="input" inputMode="decimal" placeholder="20;20;20" value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} aria-label="Khối lượng các sọt" />
        <button
          type="button"
          className="btn-ghost shrink-0 px-3"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const v = value.trim();
            onChange(v && !v.endsWith(';') ? `${v};` : v);
            ref.current?.focus();
          }}
        >
          ; sọt
        </button>
      </div>
      <div className="flex gap-3 text-xs tabular-nums">
        <span>
          KL100 <b className="text-sm">{formatNumber(line.kl100)}</b>
        </span>
        <span>
          KL85 <b className="text-sm text-brand">{formatNumber(line.kl85)}</b>
        </span>
        <span>
          Sọt <b className="text-sm">{line.basketCount}</b>
        </span>
      </div>
    </div>
  );
}

function GardenToggles({ value, onToggle, disabled }: { value: Garden[]; onToggle: (g: Garden) => void; disabled?: Garden[] }) {
  return (
    <div className="flex gap-1">
      {GARDENS.map((g) => {
        const on = value.includes(g);
        return (
          <button
            key={g}
            type="button"
            aria-pressed={on}
            disabled={disabled?.includes(g)}
            onClick={() => onToggle(g)}
            className={`h-10 w-10 rounded-lg border text-sm font-extrabold disabled:opacity-30 ${on ? `${GARDEN_BG[g]} border-transparent text-white` : 'border-line bg-white'}`}
          >
            {g}
          </button>
        );
      })}
    </div>
  );
}

function VehicleSelect({ value, onChange, allowNone = true }: { value: string | null; onChange: (v: string | null) => void; allowNone?: boolean }) {
  const t = useT();
  const ref = useReference();
  return (
    <select className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      {allowNone ? <option value="">{t(NO_VEHICLE_OPTION_LABEL)}</option> : <option value="">— Chọn mã xe —</option>}
      {ref.vehicles.map((v) => (
        <option key={v.code} value={v.code}>
          {v.code}
        </option>
      ))}
      {value && !ref.vehicles.some((v) => v.code === value) && <option value={value}>{value}</option>}
    </select>
  );
}
export { VehicleSelect };

export default function Weighing() {
  const auth = useAuth();
  const t = useT();
  const toast = useToast();
  const ref = useReference();
  const [team, setTeam] = useState(auth.teamCode ?? '');
  useEffect(() => {
    if (!team && ref.teams[0]) setTeam(ref.teams[0].code);
  }, [team, ref.teams]);
  const workers = useWorkers(team || '__none__');
  // Admin: tất cả phần cây của tổ; tài khoản tổ/nhóm: chỉ phần cây trong phạm vi PC được giao (mockup V21)
  const named = useMemo(() => (workers ?? []).filter((w) => auth.isAdmin || pcInRange(w.pc, auth.pcFrom, auth.pcTo)), [workers, auth.isAdmin, auth.pcFrom, auth.pcTo]);
  const wmap = useMemo(() => new Map((workers ?? []).map((w) => [w.id, w])), [workers]);

  const [date, setDate] = useState(localISO());
  const [vehicle, setVehicle] = useState<string | null>(null);
  const [latexType, setLatexType] = useState<LatexType>('MDC');
  const [stimulant, setStimulant] = useState(false);
  const [pefc, setPefc] = useState(false);
  const [note, setNote] = useState('');
  const [tripNo, setTripNo] = useState(1);
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const slips = useSlips();

  // Liệt kê sẵn toàn bộ công nhân có tên của tổ (sắp theo PC)
  const listedFor = useRef('');
  useEffect(() => {
    if (!workers || listedFor.current === team) return;
    listedFor.current = team;
    setRows(named.map((w) => ({ key: newKey(), workerId: w.id, gardens: [], weights: {}, note: '' })));
  }, [workers, named, team]);

  // Mã chuyến tự tăng theo (ngày, mã xe)
  useEffect(() => {
    void nextTripFor(date, vehicle).then(setTripNo);
  }, [date, vehicle, slips]);

  const update = (key: string, patch: Partial<EntryRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const totals = useMemo(() => {
    let kl100 = 0;
    let kl85 = 0;
    let n = 0;
    for (const r of rows)
      for (const g of r.gardens) {
        const l = computeWeightLine(parseWeights(r.weights[g]));
        kl100 += l.kl100;
        kl85 += l.kl85;
        if (l.basketCount) n++;
      }
    return { kl100: round2(kl100), kl85: round2(kl85), n };
  }, [rows]);

  async function submit() {
    setErr(null);
    const used = rows.filter((r) => r.gardens.length);
    if (!used.length) return setErr('Chưa có số phần cây nào được chọn vườn và nhập khối lượng');
    const lines: LatexSlipLine[] = [];
    for (const r of used) {
      const w = wmap.get(r.workerId);
      if (!w) return setErr('Có dòng đã chọn vườn nhưng chưa chọn số phần cây');
      for (const g of r.gardens) {
        const weights = parseWeights(r.weights[g]);
        if (!weights.length) return setErr(`Phần cây số ${w.pc}: vườn ${g} chưa có khối lượng sọt hợp lệ`);
        lines.push({ id: crypto.randomUUID(), workerId: w.id, garden: g, ...computeWeightLine(weights), note: r.note });
      }
    }
    const slipTeam = wmap.get(lines[0].workerId)!.teamCode; // tổ của phiếu = tổ của phần cây dòng đầu
    setBusy(true);
    try {
      const nums = await proposeSlipNumbers(slipTeam, date, vehicle);
      const slip: LatexSlip = { id: crypto.randomUUID(), slipDate: date, deliveryCode: nums.code, teamCode: slipTeam, vehicleCode: vehicle, tripNo: nums.tripNo, latexType, stimulant, pefc, note, lines };
      await saveSlip(slip);
      toast(`Đã lưu sổ mủ ${nums.code}${vehicle ? '' : ' — mủ chuyển sang Mủ chờ xe'}`);
      setRows(named.map((w) => ({ key: newKey(), workerId: w.id, gardens: [], weights: {}, note: '' })));
      setNote('');
      setVehicle(null);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Sổ mủ" sub="Khối lượng các sọt theo từng số phần cây" />
      {!auth.isAdmin && (auth.pcFrom || auth.pcTo) ? <p className="-mt-2 mb-3 text-xs text-muted">Tài khoản nhập sản lượng {pcRangeText(auth.pcFrom, auth.pcTo)}.</p> : null}
      <div className="card mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <Field label={t('Ngày')}>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value || localISO())} />
          </Field>
          {auth.isAdmin && (
            <Field label={`${t('Tổ')} (danh sách phần cây)`}>
              <select className="select" value={team} onChange={(e) => setTeam(e.target.value)}>
                {ref.teams.map((x) => (
                  <option key={x.code} value={x.code}>
                    {t('Tổ')} {x.code}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field asLabel label={t('Mã xe')}>
            <VehicleSelect value={vehicle} onChange={setVehicle} />
          </Field>
          <Field label={t('Loại mủ')}>
            <select className="select" value={latexType} onChange={(e) => setLatexType(e.target.value as LatexType)}>
              {LATEX_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(LATEX_TYPE_LABEL[x])} ({x})
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Kích thích')}>
            <YesNo value={stimulant} onChange={setStimulant} />
          </Field>
          <Field label="PEFC Controlled Sources">
            <YesNo value={pefc} onChange={setPefc} />
          </Field>
          <Field label={`${t('Mã chuyến')} (tự tăng)`}>
            <input className="input font-bold" value={tripNo} readOnly />
          </Field>
        </div>
        <Field label={t('Ghi chú')} className="mt-3">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-muted">
          {rows.length} dòng · {totals.n} dòng vườn có KL · KL100 <b className="text-ink">{formatNumber(totals.kl100)}</b> · KL85 <b className="text-brand">{formatNumber(totals.kl85)}</b>
        </div>
        <button className="btn-soft btn-sm" onClick={() => setRows((rs) => [{ key: newKey(), workerId: '', gardens: [], weights: {}, note: '' }, ...rs])}>
          {t('+ Thêm mới')}
        </button>
      </div>
      <div className="space-y-2">
        {rows.map((r) => {
          const w = wmap.get(r.workerId);
          return (
            <div key={r.key} className={`rounded-xl border bg-white p-3 ${r.gardens.length ? 'border-brand-2' : 'border-line'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <select className="select max-w-64 min-w-40 flex-1" value={r.workerId} onChange={(e) => update(r.key, { workerId: e.target.value })} aria-label="Số phần cây">
                  <option value="">{t('Chọn số phần cây...')}</option>
                  {named.map((x) => (
                    <option key={x.id} value={x.id}>
                      {workerLabel(x)}
                    </option>
                  ))}
                </select>
                <GardenToggles
                  value={r.gardens}
                  onToggle={(g) => update(r.key, { gardens: r.gardens.includes(g) ? r.gardens.filter((x) => x !== g) : [...r.gardens, g] })}
                />
                <input className="input max-w-48 min-w-28 flex-1" placeholder={t('Ghi chú')} value={r.note} onChange={(e) => update(r.key, { note: e.target.value })} />
                <button className="btn-danger btn-sm ml-auto" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label="Xóa dòng">
                  ✕
                </button>
              </div>
              {r.gardens.map((g) => (
                <div key={g} className="mt-2 flex items-center gap-2 border-t border-line pt-2">
                  <GardenTag g={g} />
                  <WeightsInput value={r.weights[g] ?? ''} onChange={(v) => update(r.key, { weights: { ...r.weights, [g]: v } })} autoFocus />
                </div>
              ))}
            </div>
          );
        })}
        {workers && !rows.length && <Empty>Tổ chưa có số phần cây trong phạm vi của tài khoản</Empty>}
      </div>
      {err && <div className="mt-3 rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
      <div className="sticky bottom-16 z-10 mt-3 flex justify-end lg:bottom-2">
        <button className="btn-primary shadow-lg" disabled={busy} onClick={() => void submit()}>
          {t('Lưu sổ mủ')}
        </button>
      </div>

      <SlipLedger slips={slips} />
    </div>
  );
}

// ------------------------------------------------------------------ Danh sách sổ mủ đã lưu
function SlipLedger({ slips }: { slips: SlipRow[] | undefined }) {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const auth = useAuth();
  const today = localISO();
  const [editing, setEditing] = useState<SlipRow | null>(null);
  const rows = useMemo(
    () => (slips ?? []).filter((s) => s.slipDate === today).sort((a, b) => b.slipDate.localeCompare(a.slipDate) || b.deliveryCode.localeCompare(a.deliveryCode)),
    [slips, today],
  );

  async function remove(s: SlipRow) {
    const ok = await confirm({
      title: 'Xóa phiếu sổ mủ',
      message: (
        <>
          Xóa phiếu <b>{s.deliveryCode}</b>? Phiếu giao nhận thường đi kèm, các dòng lấy từ phiếu này trong phiếu phát sinh và phiếu phát sinh không còn dòng sẽ bị xóa theo.
        </>
      ),
      danger: true,
      confirmText: t('Xóa'),
    });
    if (!ok) return;
    try {
      await deleteSlip(s.id);
      toast('Đã xóa phiếu sổ mủ');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  return (
    <div className="mt-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-extrabold text-brand-dark">Sổ mủ đã lưu</h2>
        <p className="text-xs text-muted">Chỉ hiện các phiếu hôm nay ({formatDateVN(today)}). Phiếu ngày trước xem ở Phiếu giao nhận / Mủ chờ xe / Báo cáo.</p>
      </div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('Ngày')}</th>
              <th>{t('Tổ')}</th>
              <th>{t('ID phiếu giao nhận')}</th>
              <th>{t('Mã xe')}</th>
              <th>{t('Mã chuyến')}</th>
              <th>{t('Loại mủ')}</th>
              <th>{t('Kích thích')}</th>
              <th>PEFC</th>
              <th>{t('Vườn cây')}</th>
              <th className="text-right">KL100</th>
              <th className="text-right">KL85</th>
              <th>{t('Thao tác')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const kl100 = round2(s.lines.reduce((a, l) => a + l.kl100, 0));
              const kl85 = round2(s.lines.reduce((a, l) => a + l.kl85, 0));
              return (
                <tr key={s.id}>
                  <td className="whitespace-nowrap">{formatDateVN(s.slipDate)}</td>
                  <td>{teamShort(s.teamCode)}</td>
                  <td className="font-bold whitespace-nowrap">
                    {s.deliveryCode} {s._version === 0 && <span className="badge-gray" title="Số tạm — máy chủ cấp số chính thức khi đồng bộ">số tạm</span>} <SyncBadge status={s._status} error={s._error} />
                  </td>
                  <td>{s.vehicleCode ?? <span className="badge-wait">{t('Không có xe')}</span>}</td>
                  <td>{s.tripNo}</td>
                  <td>{s.latexType}</td>
                  <td>{t(s.stimulant ? 'Có' : 'Không')}</td>
                  <td>{t(s.pefc ? 'Có' : 'Không')}</td>
                  <td className="whitespace-nowrap">
                    {[...new Set(s.lines.map((l) => l.garden))].sort().map((g) => (
                      <span key={g} className="mr-1">
                        <GardenTag g={g} />
                      </span>
                    ))}
                  </td>
                  <td className="text-right tabular-nums">{formatNumber(kl100)}</td>
                  <td className="text-right font-bold text-brand tabular-nums">{formatNumber(kl85)}</td>
                  <td className="whitespace-nowrap">
                    <button className="btn-soft btn-sm" onClick={() => setEditing(s)}>
                      {t('Sửa')}
                    </button>{' '}
                    {s.vehicleCode && (
                      <Link className="btn-ghost btn-sm" to={`/delivery/${s.id}`}>
                        {t('Phiếu giao nhận →')}
                      </Link>
                    )}{' '}
                    {auth.can('latex.delete') && (
                      <button className="btn-danger btn-sm" onClick={() => void remove(s)}>
                        {t('Xóa')}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {slips && !rows.length && <Empty>Hôm nay chưa có phiếu sổ mủ.</Empty>}
      </div>
      {editing && <SlipEditModal key={editing.id} slip={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ Sửa phiếu
interface EditLine {
  id: string;
  workerId: string;
  garden: Garden;
  weights: string;
  note: string;
}
function SlipEditModal({ slip, onClose }: { slip: SlipRow; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const workers = useWorkers();
  const auth = useAuth();
  const named = useMemo(() => (workers ?? []).filter((w) => w.teamCode === slip.teamCode && (auth.isAdmin || pcInRange(w.pc, auth.pcFrom, auth.pcTo))), [workers, slip.teamCode, auth.isAdmin, auth.pcFrom, auth.pcTo]);
  const [vehicle, setVehicle] = useState<string | null>(slip.vehicleCode);
  const [tripNo, setTripNo] = useState(String(slip.tripNo));
  const [latexType, setLatexType] = useState<LatexType>(slip.latexType);
  const [stimulant, setStimulant] = useState(slip.stimulant);
  const [pefc, setPefc] = useState(slip.pefc);
  const [note, setNote] = useState(slip.note);
  const [lines, setLines] = useState<EditLine[]>(() => slip.lines.map((l) => ({ id: l.id, workerId: l.workerId, garden: l.garden, weights: l.weights.join(';'), note: l.note })));
  const [allocated, setAllocated] = useState<Map<string, number>>(new Map());
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void localAllocations().then((a) => setAllocated(a.byLine));
  }, []);

  const upd = (id: string, p: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));

  async function changeVehicle(v: string | null) {
    setVehicle(v);
    if (v !== slip.vehicleCode) setTripNo(String(await nextTripFor(slip.slipDate, v, slip.id)));
    else setTripNo(String(slip.tripNo));
  }

  async function save() {
    setErr(null);
    if (!lines.length) return setErr('Phiếu phải có ít nhất 1 dòng');
    const out: LatexSlipLine[] = [];
    for (const [i, l] of lines.entries()) {
      if (!l.workerId) return setErr(`Dòng ${i + 1}: chưa chọn số phần cây`);
      const weights = parseWeights(l.weights);
      if (!weights.length) return setErr(`Dòng ${i + 1}: chưa có khối lượng sọt hợp lệ`);
      out.push({ id: l.id, workerId: l.workerId, garden: l.garden, ...computeWeightLine(weights), note: l.note });
    }
    const trip = Number(tripNo);
    if (!Number.isInteger(trip) || trip < 1) return setErr('Mã chuyến không hợp lệ');
    try {
      await saveSlip({ ...(stripMeta(slip) as LatexSlip), vehicleCode: vehicle, tripNo: trip, latexType, stimulant, pefc, note, lines: out }, slip);
      toast('Đã lưu thay đổi');
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`${t('Chỉnh sửa sổ mủ')} · ${slip.deliveryCode}`}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            {t('Hủy')}
          </button>
          <button className="btn-primary" onClick={() => void save()}>
            {t('Lưu thay đổi')}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Field label={t('Ngày')}>
          <input className="input" value={formatDateVN(slip.slipDate)} readOnly />
        </Field>
        <Field asLabel label={t('Mã xe')}>
          <VehicleSelect value={vehicle} onChange={(v) => void changeVehicle(v)} />
        </Field>
        <Field label={t('Mã chuyến')}>
          <input className="input" inputMode="numeric" value={tripNo} onChange={(e) => setTripNo(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label={t('Loại mủ')}>
          <select className="select" value={latexType} onChange={(e) => setLatexType(e.target.value as LatexType)}>
            {LATEX_TYPES.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('Kích thích')}>
          <YesNo value={stimulant} onChange={setStimulant} />
        </Field>
        <Field label="PEFC">
          <YesNo value={pefc} onChange={setPefc} />
        </Field>
      </div>
      <Field label={t('Ghi chú')} className="mt-3">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {vehicle !== slip.vehicleCode && (
        <div className="mt-3 rounded-lg bg-soft p-2 text-xs text-brand">
          {vehicle ? 'Phiếu sẽ trở thành phiếu giao nhận thường (cùng ID).' : 'Phiếu giao nhận thường sẽ bị bỏ, mủ chuyển sang Mủ chờ xe.'}
        </div>
      )}
      <div className="mt-4 space-y-2">
        {lines.map((l) => {
          const usedGardens = lines.filter((x) => x.workerId === l.workerId && x.id !== l.id).map((x) => x.garden);
          const alloc = allocated.get(l.id) ?? 0;
          return (
            <div key={l.id} className="rounded-lg border border-line p-2">
              <div className="flex flex-wrap items-center gap-2">
                <select className="select max-w-64 min-w-40 flex-1" value={l.workerId} onChange={(e) => upd(l.id, { workerId: e.target.value })} disabled={alloc > 0}>
                  <option value="">{t('Chọn số phần cây...')}</option>
                  {named.map((x) => (
                    <option key={x.id} value={x.id}>
                      {workerLabel(x)}
                    </option>
                  ))}
                  {l.workerId && !named.some((x) => x.id === l.workerId) && <option value={l.workerId}>(phần cây khác tổ / ngoài phạm vi / đã xóa)</option>}
                </select>
                <select className="select w-24" value={l.garden} onChange={(e) => upd(l.id, { garden: e.target.value as Garden })} disabled={alloc > 0}>
                  {GARDENS.map((g) => (
                    <option key={g} value={g} disabled={usedGardens.includes(g)}>
                      {t('Vườn')} {g}
                    </option>
                  ))}
                </select>
                <button
                  className="btn-soft btn-sm"
                  disabled={!GARDENS.some((g) => g !== l.garden && !usedGardens.includes(g))}
                  onClick={() => {
                    const g = GARDENS.find((x) => x !== l.garden && !usedGardens.includes(x))!;
                    setLines((ls) => {
                      const i = ls.findIndex((x) => x.id === l.id);
                      const copy = [...ls];
                      copy.splice(i + 1, 0, { id: crypto.randomUUID(), workerId: l.workerId, garden: g, weights: '', note: '' });
                      return copy;
                    });
                  }}
                >
                  + {t('Vườn')}
                </button>
                {alloc > 0 && <span className="badge-partial">Đã ghép {formatNumber(alloc)} kg</span>}
                <button className="btn-danger btn-sm ml-auto" disabled={alloc > 0} onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}>
                  ✕
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <WeightsInput value={l.weights} onChange={(v) => upd(l.id, { weights: v })} />
                <input className="input max-w-48" placeholder={t('Ghi chú')} value={l.note} onChange={(e) => upd(l.id, { note: e.target.value })} />
              </div>
            </div>
          );
        })}
        <button className="btn-soft btn-sm" onClick={() => setLines((ls) => [...ls, { id: crypto.randomUUID(), workerId: '', garden: 'A', weights: '', note: '' }])}>
          {t('+ Thêm mới')}
        </button>
      </div>
      {err && <div className="mt-3 rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
    </Modal>
  );
}
