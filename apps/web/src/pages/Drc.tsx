/**
 * Phiếu đo DRC + DRC tổ (mockup V21, Phòng KHĐT và Admin).
 * - DRC (%) tự tính: Test nhanh = m2·0,7/m1·100; Sấy mẫu = m2/m1·100 (làm tròn 6 chữ số).
 * - Hạn tạo/sửa: KHĐT chỉ hôm nay, Admin 5 ngày gần nhất. Không có chức năng xóa (như mockup).
 * - Lần đo = 1 + lần lớn nhất của cùng (mã mẫu, phiếu giao nhận, địa điểm, phương pháp, loại mủ); máy chủ cấp lại khi đồng bộ.
 */
import { useMemo, useState } from 'react';
import {
  aggregateDrc,
  calculateDrc,
  DRC_LOCATIONS,
  DRC_METHODS,
  drcDateAllowed,
  earliestDrcDate,
  formatDateVN,
  formatNumber,
  groupDrcTeams,
  LATEX_TYPE_LABEL,
  LATEX_TYPES,
  localISO,
  nextDrcAttempt,
  type DrcLocation,
  type DrcMeasurement,
  type DrcMethod,
  type LatexType,
} from '@cs/shared';
import { stripMeta } from '@cs/sync-engine';
import { saveDrc } from '../data/domain';
import { Empty, errMsg, Field, Modal, PageHeader, SyncBadge } from '../components/ui';
import { useAuth, useDrc, useReference, useSlips, type DrcRow } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { useDeliveryDocs, type DeliveryDoc } from './Delivery';

const EXPIRED = 'Phiếu đã quá thời hạn sửa. KHĐT chỉ sửa hôm nay, Admin trong 5 ngày gần nhất.';
const pct = (v: number | null) => (v === null ? '—' : `${new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}%`);

export default function Drc() {
  const auth = useAuth();
  const toast = useToast();
  const rows = useDrc();
  const docs = useDeliveryDocs();
  const today = localISO();
  const [tab, setTab] = useState<'list' | 'teams'>('list');
  const [editing, setEditing] = useState<DrcRow | 'new' | null>(null);
  const docById = useMemo(() => new Map((docs ?? []).map((d) => [d.id, d])), [docs]);

  function open(r?: DrcRow) {
    if (r && !drcDateAllowed(r.measureDate, auth.role, today)) return toast(EXPIRED, 'error');
    setEditing(r ?? 'new');
  }

  return (
    <div>
      <PageHeader
        title={tab === 'list' ? 'Phiếu đo DRC' : 'DRC tổ'}
        actions={
          tab === 'list' &&
          auth.can('drc.write') && (
            <button className="btn-primary" onClick={() => open()}>
              + Phiếu đo DRC
            </button>
          )
        }
      />
      <div className="mb-3 flex gap-2">
        <button className={tab === 'list' ? 'btn-primary' : 'btn-ghost'} onClick={() => setTab('list')}>
          Phiếu đo DRC
        </button>
        <button className={tab === 'teams' ? 'btn-primary' : 'btn-ghost'} onClick={() => setTab('teams')}>
          DRC tổ
        </button>
      </div>
      {tab === 'list' ? <DrcList rows={rows} docById={docById} onOpen={open} /> : <DrcTeams rows={rows} docById={docById} onOpen={open} />}
      {editing && <DrcModal key={editing === 'new' ? 'new' : editing.id} row={editing === 'new' ? null : editing} rows={rows ?? []} docs={docs ?? []} onClose={() => setEditing(null)} />}
    </div>
  );
}

function DrcList({ rows, docById, onOpen }: { rows: DrcRow[] | undefined; docById: Map<string, DeliveryDoc>; onOpen: (r: DrcRow) => void }) {
  const auth = useAuth();
  const today = localISO();
  const [date, setDate] = useState(today);
  const [q, setQ] = useState('');
  const isAdmin = auth.role === 'admin';
  const day = drcDateAllowed(date, auth.role, today) ? date : today;
  const list = (rows ?? [])
    .filter((r) => r.measureDate === day && [r.sample, docById.get(r.deliveryId)?.code ?? '', r.location, r.method, r.latexType, r.note].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b._updatedAt ?? 0) - (a._updatedAt ?? 0));
  return (
    <div className="card">
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="input max-w-xs flex-1" placeholder="Tìm mã mẫu / ID phiếu" value={q} onChange={(e) => setQ(e.target.value)} />
        <input type="date" className="input w-44" value={day} min={isAdmin ? earliestDrcDate(today) : today} max={today} disabled={!isAdmin} onChange={(e) => setDate(e.target.value || today)} aria-label="Ngày đo" />
      </div>
      <div className="table-wrap max-h-[65vh] overflow-auto">
        <table className="tbl min-w-[480px]">
          <thead>
            <tr>
              <th>Mã mẫu</th>
              <th>Địa điểm</th>
              <th>Loại mủ</th>
              <th className="text-right">DRC (%)</th>
              <th>Phương pháp</th>
              <th>Lần đo</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr
                key={r.id}
                tabIndex={0}
                role="button"
                aria-label="Sửa phiếu DRC"
                className="cursor-pointer hover:bg-soft"
                onClick={() => onOpen(r)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(r);
                  }
                }}
              >
                <td className="font-bold">
                  Tổ {r.sample} <SyncBadge status={r._status} error={r._error} />
                </td>
                <td>{r.location}</td>
                <td>{LATEX_TYPE_LABEL[r.latexType]}</td>
                <td className="text-right tabular-nums">{formatNumber(r.percent)}%</td>
                <td>{r.method}</td>
                <td>{r.attempt}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && !list.length && <Empty>Chưa có phiếu đo DRC trong ngày đã chọn.</Empty>}
      </div>
    </div>
  );
}

function DrcTeams({ rows, docById, onOpen }: { rows: DrcRow[] | undefined; docById: Map<string, DeliveryDoc>; onOpen: (r: DrcRow) => void }) {
  const [date, setDate] = useState(localISO());
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<ReturnType<typeof groupDrcTeams<DrcRow>>[number] | null>(null);
  const groups = useMemo(
    () => groupDrcTeams(rows ?? []).filter((g) => (!date || g.date === date) && `Tổ ${g.sample} ${LATEX_TYPE_LABEL[g.latexType as LatexType]} ${g.method}`.toLowerCase().includes(q.toLowerCase())),
    [rows, date, q],
  );
  let lastDate = '';
  return (
    <div className="card">
      <div className="mb-3 flex flex-wrap gap-2">
        <input type="date" className="input w-44" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ngày" />
        <input className="input max-w-xs flex-1" placeholder="Tìm tổ / loại mủ / phương pháp" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="mb-2 text-xs text-muted">DRC tổ = trung bình cộng các lần đo cùng địa điểm.</p>
      <div className="table-wrap">
        <table className="tbl min-w-[800px]">
          <thead>
            <tr>
              <th>Mã mẫu</th>
              <th>Loại mủ</th>
              <th>Số lần đo</th>
              <th className="text-right">DRC vườn cây</th>
              <th className="text-right">DRC trạm cân</th>
              <th>Phương pháp</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {groups.flatMap((g) => {
              const out = [];
              if (g.date !== lastDate) {
                lastDate = g.date;
                out.push(
                  <tr key={`d-${g.date}`}>
                    <td colSpan={7} className="bg-soft font-bold">
                      {formatDateVN(g.date)}
                    </td>
                  </tr>,
                );
              }
              out.push(
                <tr key={`${g.date}|${g.sample}|${g.latexType}|${g.method}`}>
                  <td className="font-bold">Tổ {g.sample}</td>
                  <td>{LATEX_TYPE_LABEL[g.latexType as LatexType]}</td>
                  <td>{g.rows.length}</td>
                  <td className="text-right tabular-nums">{pct(aggregateDrc(g.rows.filter((r) => r.location === 'Vườn cây')))}</td>
                  <td className="text-right tabular-nums">{pct(aggregateDrc(g.rows.filter((r) => r.location === 'Trạm cân')))}</td>
                  <td>{g.method}</td>
                  <td>
                    <button className="btn-ghost btn-sm" aria-label="Chi tiết DRC tổ" onClick={() => setDetail(g)}>
                      ›
                    </button>
                  </td>
                </tr>,
              );
              return out;
            })}
          </tbody>
        </table>
        {rows && !groups.length && <Empty>Chưa có kết quả DRC tổ theo bộ lọc.</Empty>}
      </div>
      {detail && (
        <Modal open wide onClose={() => setDetail(null)} title={`Tổ ${detail.sample} · ${formatDateVN(detail.date)} · ${detail.method}`}>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>ID phiếu đo</th>
                  <th>ID phiếu giao nhận</th>
                  <th>Mã A</th>
                  <th>Địa điểm</th>
                  <th className="text-right">m1</th>
                  <th className="text-right">m2</th>
                  <th className="text-right">DRC (%)</th>
                  <th>Lần đo</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {detail.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="text-xs">{r.id.slice(0, 8)}</td>
                    <td className="font-bold">{docById.get(r.deliveryId)?.code ?? '(không tìm thấy)'}</td>
                    <td>—</td>
                    <td>{r.location}</td>
                    <td className="text-right tabular-nums">{formatNumber(r.m1)}</td>
                    <td className="text-right tabular-nums">{formatNumber(r.m2)}</td>
                    <td className="text-right tabular-nums">{formatNumber(r.percent)}%</td>
                    <td>{r.attempt}</td>
                    <td>
                      <button
                        className="btn-ghost btn-sm"
                        onClick={() => {
                          setDetail(null);
                          onOpen(r);
                        }}
                      >
                        Mở phiếu đo
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">Mã A (số phiếu trạm cân) chưa có: chức năng Trạm cân trong mockup đang tắt.</p>
        </Modal>
      )}
    </div>
  );
}

function DrcModal({ row, rows, docs, onClose }: { row: DrcRow | null; rows: DrcRow[]; docs: DeliveryDoc[]; onClose: () => void }) {
  const auth = useAuth();
  const toast = useToast();
  const ref = useReference();
  const slips = useSlips();
  const today = localISO();
  const isAdmin = auth.role === 'admin';
  const [date, setDate] = useState(row?.measureDate ?? today);
  const [sample, setSample] = useState(row?.sample ?? '');
  const [deliveryId, setDeliveryId] = useState(row?.deliveryId ?? '');
  const [location, setLocation] = useState<DrcLocation>(row?.location ?? 'Vườn cây');
  const [latexType, setLatexType] = useState<LatexType>(row?.latexType ?? 'MDC');
  const [method, setMethod] = useState<DrcMethod>(row?.method ?? 'Test nhanh');
  const [m1, setM1] = useState(row ? String(row.m1) : '');
  const [m2, setM2] = useState(row ? String(row.m2) : '');
  const [note, setNote] = useState(row?.note ?? '');
  const [err, setErr] = useState<string | null>(null);

  const options = docs.filter((d) => d.date === date || d.id === row?.deliveryId);
  const doc = options.find((d) => d.id === deliveryId);
  const percent = calculateDrc(method, m1, m2);
  const attempt = row && row.sample === sample && row.deliveryId === deliveryId && row.location === location && row.method === method && row.latexType === latexType ? row.attempt : nextDrcAttempt(rows, { sample, deliveryId, location, method, latexType }, row?.id);

  /** Loại mủ mặc định theo phiếu nguồn (mockup deliveryInfo). */
  function pickDelivery(id: string) {
    setDeliveryId(id);
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    const src = d.generated ? (slips ?? []).find((s) => d.row && 'lines' in d.row && (d.row.lines as Array<{ sourceSlipId?: string }>).some((l) => l.sourceSlipId === s.id)) : (slips ?? []).find((s) => s.id === d.id);
    if (src) setLatexType(src.latexType);
  }

  async function submit() {
    setErr(null);
    if ((row && !drcDateAllowed(row.measureDate, auth.role, today)) || !drcDateAllowed(date, auth.role, today)) return setErr('Không được sửa phiếu ngoài thời hạn: KHĐT chỉ trong hôm nay, Admin trong 5 ngày gần nhất.');
    if (!doc || (doc.date !== date && doc.id !== row?.deliveryId)) return setErr('Chọn ID phiếu giao nhận đúng ngày đo');
    if (!sample || !ref.teams.some((x) => x.code === sample)) return setErr('Chọn tổ trong danh sách mã mẫu');
    if (!(Number(m1) > 0)) return setErr('m1 phải lớn hơn 0');
    if (m2 === '' || !Number.isFinite(Number(m2)) || Number(m2) < 0) return setErr('Nhập m2 hợp lệ, không nhỏ hơn 0');
    if (percent === null || percent < 0 || percent > 100) return setErr('DRC phải từ 0 đến 100%');
    const data: DrcMeasurement = {
      id: row?.id ?? crypto.randomUUID(),
      measureDate: date,
      sample,
      deliveryKind: doc.generated ? 'note' : 'slip',
      deliveryId: doc.id,
      location,
      latexType,
      method,
      m1: Number(m1),
      m2: Number(m2),
      percent,
      note: note.trim(),
      attempt,
    };
    try {
      await saveDrc(data, auth.role, today, row ? (stripMeta(row) as DrcMeasurement) : undefined);
      toast(row ? 'Đã cập nhật phiếu đo DRC' : 'Đã lưu phiếu đo DRC');
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Phiếu đo DRC"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Hủy
          </button>
          {auth.can('drc.write') && (
            <button className="btn-primary" onClick={() => void submit()}>
              Lưu phiếu đo
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Ngày *">
          <input
            type="date"
            className="input"
            value={date}
            readOnly={!isAdmin}
            min={isAdmin ? earliestDrcDate(today) : today}
            max={today}
            onChange={(e) => {
              setDate(e.target.value || today);
              setDeliveryId('');
            }}
          />
        </Field>
        <Field label="Mã mẫu *">
          <select className="select" value={sample} onChange={(e) => setSample(e.target.value)}>
            <option value="">Chọn tổ</option>
            {ref.teams.map((x) => (
              <option key={x.code} value={x.code}>
                Tổ {x.code}
              </option>
            ))}
          </select>
        </Field>
        <Field asLabel label="ID phiếu giao nhận *">
          <select className="select" value={deliveryId} onChange={(e) => pickDelivery(e.target.value)}>
            <option value="">{options.length ? 'Chọn ID phiếu giao nhận' : 'Chưa có phiếu giao nhận trong ngày'}</option>
            {options.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code}
                {d.generated ? ' (phát sinh)' : ''}
              </option>
            ))}
          </select>
          {doc && <p className="mt-1 text-xs text-muted">Xe: {doc.vehicleCode}</p>}
        </Field>
        <Field label="Địa điểm">
          <Radios name="drcLocation" values={DRC_LOCATIONS} value={location} onChange={setLocation} label={(v) => v} />
        </Field>
        <Field label="Loại mủ">
          <Radios name="drcLatex" values={LATEX_TYPES} value={latexType} onChange={setLatexType} label={(v) => `${LATEX_TYPE_LABEL[v]} (${v})`} />
        </Field>
        <Field label="Phương pháp">
          <Radios name="drcMethod" values={DRC_METHODS} value={method} onChange={setMethod} label={(v) => v} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="m1 (g) *">
            <input className="input" inputMode="decimal" value={m1} onChange={(e) => setM1(e.target.value.replace(',', '.'))} />
          </Field>
          <Field label="m2 (g) *">
            <input className="input" inputMode="decimal" value={m2} onChange={(e) => setM2(e.target.value.replace(',', '.'))} />
          </Field>
          <Field label="DRC (%) — tự tính">
            <input className="input font-bold" readOnly value={percent === null ? '' : String(percent)} />
          </Field>
          <Field label="Lần đo">
            <input className="input" readOnly value={attempt} />
          </Field>
        </div>
        <p className="text-xs text-muted">{method === 'Test nhanh' ? 'Test nhanh: DRC = m2 × 0,7 / m1 × 100' : 'Sấy mẫu: DRC = m2 / m1 × 100'}</p>
        <Field label="Ghi chú">
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {row && <SyncBadge status={row._status} error={row._error} />}
        {err && <div className="rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
      </div>
    </Modal>
  );
}

function Radios<T extends string>({ name, values, value, onChange, label }: { name: string; values: readonly T[]; value: T; onChange: (v: T) => void; label: (v: T) => string }) {
  return (
    <div className="flex gap-2" role="radiogroup">
      {values.map((v) => (
        <label key={v} className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-2 text-sm font-bold ${value === v ? 'border-brand bg-brand text-white' : 'border-line bg-white'}`}>
          <input type="radio" className="sr-only" name={name} checked={value === v} onChange={() => onChange(v)} />
          {label(v)}
        </label>
      ))}
    </div>
  )
}
