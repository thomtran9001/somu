/**
 * Chốt công theo số phần cây (mockup V21).
 * - Bắt buộc chọn tổ; danh sách = các số phần cây của tổ trong danh mục, mặc định chọn tất cả.
 * - Chọn đúng 1 loại (Lát cạo chính / bù / trả) kèm vườn.
 * - Số phiếu mỗi (ngày, tổ, loại) giới hạn theo Cấu hình (mặc định 1); nhiều phiếu thì chọn "Phiếu chốt công".
 * - Ngoài khung giờ mở form, tài khoản tổ không lưu được.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatDateVN, localISO, quotaFor, WORK_TYPE_LABEL, WORK_TYPES, type Garden, type WorkType } from '@cs/shared';
import { saveAttendance } from '../data/domain';
import { LockBanner, useLockGuard } from '../components/LockBanner';
import { ConditionPicker, Empty, errMsg, Field, GardenPicker, PageHeader, SyncBadge, useConfirm } from '../components/ui';
import { pcLabel, useAuth, useReference, useSettings, useWorkers, type AttendanceRow, type WorkerRow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { tb } from '../lib/services';
import { useToast } from '../lib/toast';

const sheetContent = (s: { workerIds: string[]; garden: string | null; condition: string | null; note: string }) => JSON.stringify([[...s.workerIds].sort(), s.garden, s.condition, s.note]);
function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localISO(d);
}
const timeOf = (s: AttendanceRow) => new Date(s.closedAt).toLocaleString('vi-VN');

export default function Attendance() {
  const auth = useAuth();
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const ref = useReference();
  const settings = useSettings();
  const guard = useLockGuard();
  const [date, setDate] = useState(yesterday());
  const [team, setTeam] = useState<string>(auth.isAdmin ? '' : (auth.teamCode ?? ''));
  const teamPcs = useWorkers(team || '__none__');
  const pcs = useMemo(() => (team ? (teamPcs ?? []) : []), [team, teamPcs]);
  const sheets = useLiveQuery(() => tb.attendance_sheet.where('workDate').equals(date).toArray() as Promise<AttendanceRow[]>, [date]);
  const teamSheets = useMemo(() => (sheets ?? []).filter((s) => !team || s.teamCode === team), [sheets, team]);

  const [workType, setWorkType] = useState<WorkType | null>(null);
  const [garden, setGarden] = useState<Garden | null>(null);
  const [slot, setSlot] = useState<string>('new');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [condition, setCondition] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const recordsOf = (wt: WorkType) => (sheets ?? []).filter((s) => s.teamCode === team && s.workType === wt).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  const quota = workType ? quotaFor(settings, team, workType) : 1;
  const recs = workType ? recordsOf(workType) : [];
  const existing = slot === 'new' ? undefined : recs.find((s) => s.id === slot);

  // snapshot = nội dung phiếu lúc nạp vào form, để phân biệt "đồng bộ của chính mình" với "máy khác vừa sửa".
  const snapshot = useRef<{ id: string; version: number; content: string } | null>(null);
  const [stale, setStale] = useState(false);
  const formContent = () => sheetContent({ workerIds: [...selected], garden, condition, note });
  const selectAll = () => setSelected(new Set(pcs.map((w) => w.id)));

  function loadFrom(s: AttendanceRow | undefined) {
    setStale(false);
    if (s) {
      setSelected(new Set(s.workerIds));
      setCondition(s.condition);
      setNote(s.note);
      setWorkType(s.workType);
      setGarden(s.garden);
      snapshot.current = { id: s.id, version: s._version, content: sheetContent(s) };
    } else snapshot.current = null;
  }

  /** mockup fillSlots: giới hạn 1 phiếu và đã có phiếu -> nạp phiếu đó; ngược lại "Tạo phiếu mới". */
  function fillSlots(wt: WorkType | null, load: boolean) {
    if (!wt || !team) {
      setSlot('new');
      return;
    }
    const list = recordsOf(wt);
    const q = quotaFor(settings, team, wt);
    const id = q <= 1 && list.length ? list[0].id : 'new';
    setSlot(id);
    if (load && id !== 'new') loadFrom(list[0]);
    else snapshot.current = null;
  }

  // Đổi tổ -> chọn tất cả phần cây của tổ; đổi ngày -> xóa lựa chọn loại công, chế độ, ghi chú
  const loadedTeam = useRef<string | null>(null);
  useEffect(() => {
    if (!teamPcs) return;
    if (loadedTeam.current === team) return;
    loadedTeam.current = team;
    selectAll();
    fillSlots(workType, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team, teamPcs]);
  useEffect(() => {
    setWorkType(null);
    setGarden(null);
    setCondition(null);
    setNote('');
    setSlot('new');
    snapshot.current = null;
    setStale(false);
    selectAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // Phiếu đang sửa thay đổi do đồng bộ
  useEffect(() => {
    const snap = snapshot.current;
    if (!existing || !snap || snap.id !== existing.id || existing._version === snap.version) return;
    const c = sheetContent(existing);
    const f = formContent();
    if (c === snap.content || c === f) snapshot.current = { ...snap, version: existing._version, content: c };
    else if (f === snap.content) loadFrom(existing);
    else setStale(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing]);

  function pickWork(wt: WorkType, g: Garden | null) {
    const prev = workType;
    setWorkType(g ? wt : null);
    setGarden(g);
    if ((g ? wt : null) !== prev) fillSlots(g ? wt : null, true);
  }
  function pickSlot(v: string) {
    setSlot(v);
    if (v === 'new') {
      selectAll();
      setCondition(null);
      setNote('');
      snapshot.current = null;
      setStale(false);
    } else loadFrom(recs.find((s) => s.id === v));
  }

  async function submit() {
    setErr(null);
    if (!team) return toast('Vui lòng chọn tổ cần chốt công', 'error');
    if (!guard('chốt công')) return;
    if (!workType || !garden) return setErr('Vui lòng chọn 1 loại: Lát cạo chính, Lát cạo bù hoặc Lát cạo trả (kèm vườn)');
    const ids = pcs.filter((w) => selected.has(w.id)).map((w) => w.id);
    if (!ids.length) return setErr('Vui lòng chọn số phần cây trước khi chốt công');
    if (!existing && recs.length >= quota) return toast(`Đã tạo phiếu ${WORK_TYPE_LABEL[workType]} trong ngày`, 'error');
    if (stale && !(await confirm({ message: 'Phiếu này vừa được cập nhật từ thiết bị khác. Ghi đè bằng nội dung bạn đang nhập?', confirmText: 'Ghi đè' }))) return;
    const id = existing?.id ?? crypto.randomUUID();
    try {
      await saveAttendance({ id, teamCode: team, workDate: date, workType, garden, condition: condition as AttendanceRow['condition'], note: note.trim(), closedAt: new Date().toISOString(), workerIds: ids });
      snapshot.current = { id, version: existing?._version ?? 0, content: sheetContent({ workerIds: ids, garden, condition, note: note.trim() }) };
      setStale(false);
      setSlot(id);
      toast(existing ? `Đã cập nhật phiếu ${WORK_TYPE_LABEL[workType]}: ${ids.length} phần cây` : `Đã tạo phiếu ${WORK_TYPE_LABEL[workType]} ${recs.length + 1}/${quota}: ${ids.length} phần cây`);
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  const quotaLine = team ? `Ngày ${formatDateVN(date)} · Tổ ${team}: ` + WORK_TYPES.map((wt) => `${WORK_TYPE_LABEL[wt]} ${recordsOf(wt).length}/${quotaFor(settings, team, wt)}`).join(' · ') : 'Chọn tổ để chốt công.';

  return (
    <div>
      <PageHeader title="Chốt công" sub="Chốt công theo số phần cây, lấy từ Khai báo số phần cây." />
      <div className="grid gap-4 xl:grid-cols-[420px_minmax(0,1fr)]">
        <div className="card space-y-4 self-start">
          <LockBanner />
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Ngày')}>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value || yesterday())} />
            </Field>
            <Field label={`${t('Tổ')} *`}>
              <select className="select" value={team} onChange={(e) => setTeam(e.target.value)} disabled={!auth.isAdmin}>
                {auth.isAdmin && <option value="">Chọn tổ</option>}
                {(auth.isAdmin ? ref.teams.map((x) => x.code) : [auth.teamCode ?? '']).map((code) => (
                  <option key={code} value={code}>
                    {t('Tổ')} {code}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Số phần cây * (chọn nhiều)">
            <PcMultiSelect pcs={pcs} team={team} selected={selected} onChange={setSelected} />
          </Field>
          <div>
            <span className="label">{t('Loại công')} (chọn 1)</span>
            <div className="space-y-2">
              {WORK_TYPES.map((wt) => {
                const n = team ? recordsOf(wt).length : 0;
                return (
                  <div key={wt} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 ${workType === wt ? 'border-brand bg-soft' : 'border-line'}`}>
                    <div className="text-sm font-bold">
                      {t(WORK_TYPE_LABEL[wt])}
                      {n > 0 && <span className="badge-done ml-2">Đã có {n} phiếu</span>}
                    </div>
                    <GardenPicker value={workType === wt ? garden : null} onChange={(g) => pickWork(wt, g)} allowEmpty />
                  </div>
                );
              })}
            </div>
          </div>
          {workType && team && quota > 1 && (
            <Field label="Phiếu chốt công">
              <select className="select" value={slot} onChange={(e) => pickSlot(e.target.value)}>
                <option value="new">+ Tạo phiếu mới{recs.length >= quota ? ` (đã đủ ${recs.length}/${quota} phiếu, không tạo thêm được)` : ` (${recs.length + 1}/${quota})`}</option>
                {recs.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    Sửa phiếu {i + 1}/{quota} · Vườn {r.garden} · {r.workerIds.length} phần cây · {timeOf(r)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <p className="text-xs font-semibold text-brand">{quotaLine}</p>
          <Field label={t('Chế độ')}>
            <ConditionPicker value={condition} onChange={setCondition} />
          </Field>
          <Field label={t('Ghi chú')}>
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {stale && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#fff4e5] p-3 text-xs text-[#7a4f00]">
              Phiếu vừa được cập nhật từ thiết bị khác.
              <button type="button" className="btn-sm btn border border-[#e7c48a] bg-white" onClick={() => loadFrom(existing)}>
                Tải bản mới
              </button>
            </div>
          )}
          {err && <div className="rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
          <div className="flex items-center justify-end gap-2">
            {existing && <SyncBadge status={existing._status} error={existing._error} />}
            <button className="btn-primary" onClick={() => void submit()}>
              {existing && workType ? `Cập nhật phiếu ${t(WORK_TYPE_LABEL[workType])}` : t('Chốt công')}
            </button>
          </div>
        </div>
        <AttendanceList sheets={teamSheets} date={date} team={team} />
      </div>
    </div>
  );
}

function PcMultiSelect({ pcs, team, selected, onChange }: { pcs: WorkerRow[]; team: string; selected: Set<string>; onChange: (s: Set<string>) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return pcs.filter((w) => !s || pcLabel(w).toLowerCase().includes(s));
  }, [pcs, q]);
  const count = pcs.filter((w) => selected.has(w.id)).length;
  const toggle = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    onChange(n);
  };
  return (
    <div>
      <button type="button" className="select flex items-center justify-between text-left" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
        <span>{count ? `Đã chọn ${count} phần cây` : 'Chọn số phần cây...'}</span>
        <span>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="mt-2 rounded-lg border border-line bg-white p-2">
          <input className="input mb-2" placeholder="🔎 Tìm số phần cây..." value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="mb-2 flex flex-wrap gap-2">
            <button type="button" className="btn-soft btn-sm" onClick={() => onChange(new Set([...selected, ...visible.map((w) => w.id)]))}>
              Chọn tất cả phần cây
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                const n = new Set(selected);
                visible.forEach((w) => n.delete(w.id));
                onChange(n);
              }}
            >
              {t('Bỏ chọn tất cả')}
            </button>
            <button type="button" className="btn-primary btn-sm ml-auto" onClick={() => setOpen(false)}>
              {t('Xong')}
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {visible.map((w) => (
              <label key={w.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 hover:bg-soft">
                <input type="checkbox" className="h-5 w-5 accent-brand" checked={selected.has(w.id)} onChange={() => toggle(w.id)} />
                <span className="font-bold">{pcLabel(w)}</span>
              </label>
            ))}
            {!visible.length && <Empty>{team ? 'Tổ này chưa có phần cây trong danh mục.' : 'Chọn tổ để hiện danh sách phần cây.'}</Empty>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Danh sách đã chốt trong ngày, gộp theo (tổ, số phần cây) như mockup renderAttendanceRecords. */
function AttendanceList({ sheets, date, team }: { sheets: AttendanceRow[]; date: string; team: string }) {
  const t = useT();
  const workers = useWorkers();
  const wmap = useMemo(() => new Map((workers ?? []).map((w) => [w.id, w])), [workers]);
  const rows = useMemo(() => {
    const m = new Map<string, { team: string; pc: number | null; types: Record<WorkType, Set<string>>; cd: Set<string>; notes: Set<string> }>();
    for (const s of sheets)
      for (const id of s.workerIds) {
        const w = wmap.get(id);
        const key = `${s.teamCode ?? ''}|${w?.pc ?? id}`;
        const r = m.get(key) ?? { team: s.teamCode ?? '', pc: w?.pc ?? null, types: { main: new Set(), increase: new Set(), return: new Set() }, cd: new Set(), notes: new Set() };
        r.types[s.workType].add(s.garden);
        if (s.condition) r.cd.add(s.condition);
        if (s.note) r.notes.add(s.note);
        m.set(key, r);
      }
    return [...m.values()].sort((a, b) => a.team.localeCompare(b.team, undefined, { numeric: true }) || (a.pc ?? 0) - (b.pc ?? 0));
  }, [sheets, wmap]);
  const badges = (s: Set<string>) =>
    s.size ? (
      [...s].map((v) => (
        <span key={v} className="badge-done mr-1">
          {v}
        </span>
      ))
    ) : (
      <span className="text-muted">—</span>
    );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {WORK_TYPES.map((wt) => (
          <div key={wt} className="card !p-3 text-center">
            <div className="text-xs font-bold text-muted">{t(WORK_TYPE_LABEL[wt])}</div>
            <div className="text-xl font-extrabold text-brand-dark">{rows.filter((r) => r.types[wt].size).length}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        Ngày {formatDateVN(date)}
        {team ? ` · Tổ ${team}` : ''} · {rows.length} phần cây đã chốt
      </p>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('Tổ')}</th>
              <th>{t('Số phần cây')}</th>
              {WORK_TYPES.map((wt) => (
                <th key={wt}>{t(WORK_TYPE_LABEL[wt])}</th>
              ))}
              <th>{t('Chế độ')}</th>
              <th>{t('Ghi chú')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.team}|${r.pc}`}>
                <td>{r.team || '—'}</td>
                <td className="font-bold">{r.pc ?? '(đã xóa)'}</td>
                {WORK_TYPES.map((wt) => (
                  <td key={wt}>{badges(r.types[wt])}</td>
                ))}
                <td>{[...r.cd].join(', ') || '—'}</td>
                <td className="max-w-xs truncate">{[...r.notes].join('; ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>Chưa có phiếu chốt công trong ngày này.</Empty>}
      </div>
    </div>
  );
}
