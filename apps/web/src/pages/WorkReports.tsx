import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { computeReportedQty, formatDateVN, isWorkReportValid, localISO, quotaFor, workReportError, type Garden, type WorkReport } from '@cs/shared';
import { stripMeta } from '@cs/sync-engine';
import { deleteWorkReport, saveWorkReport } from '../data/domain';
import { LockBanner, useLockGuard } from '../components/LockBanner';
import { ConditionPicker, Empty, errMsg, Field, GardenPicker, PageHeader, SyncBadge, useConfirm } from '../components/ui';
import { teamShort, useAuth, useReference, useSettings, useWorkers, type WorkReportRow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { tb } from '../lib/services';
import { useToast } from '../lib/toast';

type Form = Omit<WorkReport, 'absentPc' | 'crossPc' | 'pcNoWorker'> & { absentPc: string; crossPc: string; pcNoWorker: string };

function blank(team: string, date: string, totalPc: number): Form {
  return { id: crypto.randomUUID(), teamCode: team, reportDate: date, mainGarden: undefined as unknown as Garden, increaseGarden: null, peelGarden: null, stimulantGarden: null, totalPc, pcNoWorker: '', absentPc: '', crossPc: '', reportedQty: 0, condition: null, restReason: '' };
}
const num = (s: string) => Math.max(0, Number(s) || 0);
const inputOf = (f: Form) => ({ totalPc: f.totalPc, pcNoWorker: num(f.pcNoWorker), absentPc: num(f.absentPc), crossPc: num(f.crossPc) });
const formValues = (f: Form): WorkReport => ({ ...f, ...inputOf(f), reportedQty: computeReportedQty(inputOf(f)) });
const reportContent = (r: WorkReport) =>
  JSON.stringify([r.mainGarden ?? null, r.increaseGarden, r.peelGarden, r.stimulantGarden, r.totalPc, r.pcNoWorker, r.absentPc, r.crossPc, r.condition, r.restReason]);

export default function WorkReports() {
  const auth = useAuth();
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const ref = useReference();
  const settings = useSettings();
  const guard = useLockGuard();
  const [view, setView] = useState<'form' | 'list'>('form');
  // Mockup V21: Admin phải chọn tổ báo công; tài khoản tổ bị khóa ở tổ mình
  const [team, setTeam] = useState(auth.isAdmin ? '' : (auth.teamCode ?? ''));
  const workers = useWorkers(team || '__none__');
  const totalPc = team ? (workers?.length ?? 0) : 0;
  const reports = useLiveQuery(async () => ((await tb.work_report.toArray()) as WorkReportRow[]).sort((a, b) => b.reportDate.localeCompare(a.reportDate) || a.teamCode.localeCompare(b.teamCode, undefined, { numeric: true })), []);
  const [form, setForm] = useState<Form>(() => blank(team, localISO(), 0));
  const [slot, setSlot] = useState<string>('new');
  const [err, setErr] = useState<string | null>(null);

  const quota = quotaFor(settings, team, 'report');
  const sameDay = useMemo(() => (reports ?? []).filter((r) => r.teamCode === team && r.reportDate === form.reportDate).sort((a, b) => a._updatedAt - b._updatedAt), [reports, team, form.reportDate]);
  const existing = slot === 'new' ? null : (sameDay.find((r) => r.id === slot) ?? null);

  // snapshot = nội dung lúc nạp, để phân biệt đồng bộ của chính mình với thay đổi từ máy khác.
  const loadedKey = useRef('');
  const snapshot = useRef<{ id: string; version: number; content: string } | null>(null);
  const [stale, setStale] = useState(false);
  function loadFrom(found: WorkReportRow | null) {
    setStale(false);
    if (found) {
      setForm({ ...(stripMeta(found) as WorkReport), absentPc: String(found.absentPc), crossPc: String(found.crossPc), pcNoWorker: found.pcNoWorker ? String(found.pcNoWorker) : '' });
      snapshot.current = { id: found.id, version: found._version, content: reportContent(found) };
    } else {
      setForm((f) => ({ ...blank(team, f.reportDate, totalPc), mainGarden: f.mainGarden }));
      snapshot.current = null;
    }
  }
  // Chọn (tổ, ngày): giới hạn 1 phiếu -> nạp phiếu đã có để sửa; nhiều phiếu -> mặc định tạo phiếu mới
  useEffect(() => {
    if (!reports) return;
    const key = `${team}|${form.reportDate}`;
    if (key === loadedKey.current) return;
    loadedKey.current = key;
    const first = quota <= 1 ? (sameDay[0] ?? null) : null;
    setSlot(first ? first.id : 'new');
    loadFrom(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team, form.reportDate, reports, quota]);

  useEffect(() => {
    if (!workers) return;
    // Phiếu mới: Tổng số PC tự tính theo danh mục số phần cây hiện tại
    if (!existing) {
      setForm((f) => (f.totalPc === totalPc ? f : { ...f, totalPc }));
      return;
    }
    const snap = snapshot.current;
    if (!snap || snap.id !== existing.id || existing._version === snap.version) return;
    const c = reportContent(existing);
    const f = reportContent(formValues(form));
    if (c === snap.content || c === f) snapshot.current = { ...snap, version: existing._version, content: c };
    else if (f === snap.content) loadFrom(existing);
    else setStale(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing, workers, totalPc]);

  function pickSlot(v: string) {
    setSlot(v);
    loadFrom(v === 'new' ? null : (sameDay.find((r) => r.id === v) ?? null));
  }

  const input = inputOf(form);
  const reported = computeReportedQty(input);
  const valid = isWorkReportValid(input);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    setErr(null);
    if (!team) return toast('Vui lòng chọn tổ báo công', 'error');
    if (!guard('báo công')) return;
    if (!form.mainGarden) return setErr('Vui lòng chọn vườn cạo chính');
    if (!valid) return setErr(workReportError(input));
    const others = sameDay.filter((r) => r.id !== existing?.id).length;
    if (!existing && others >= quota) return toast('Đã tạo báo công trong ngày', 'error');
    if (stale && !(await confirm({ message: 'Báo công này vừa được cập nhật từ thiết bị khác. Ghi đè bằng nội dung bạn đang nhập?', confirmText: 'Ghi đè' }))) return;
    try {
      const data = { ...formValues(form), teamCode: team };
      await saveWorkReport(data);
      snapshot.current = { id: data.id, version: existing?._version ?? 0, content: reportContent(data) };
      setStale(false);
      setSlot(data.id);
      toast(`Đã lưu báo công Tổ ${team} (${others + 1}/${quota} phiếu ngày ${formatDateVN(data.reportDate)})`);
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  async function remove(r: WorkReportRow) {
    if (!(await confirm({ message: `Xóa báo công ngày ${formatDateVN(r.reportDate)} của tổ ${r.teamCode}?`, danger: true, confirmText: t('Xóa') }))) return;
    await deleteWorkReport(r.id);
    pickSlot('new');
    toast('Đã xóa báo công');
  }

  const listRows = useMemo(() => (reports ?? []).filter((r) => auth.isAdmin || r.teamCode === auth.teamCode), [reports, auth.isAdmin, auth.teamCode]);

  return (
    <div>
      <PageHeader
        title="Báo công"
        actions={
          <div className="flex rounded-lg border border-line bg-white p-1">
            <button className={`btn-sm btn ${view === 'form' ? 'bg-brand text-white' : ''}`} onClick={() => setView('form')}>
              {existing ? t('Chỉnh sửa báo công') : t('Nhập báo công')}
            </button>
            <button className={`btn-sm btn ${view === 'list' ? 'bg-brand text-white' : ''}`} onClick={() => setView('list')}>
              {t('Danh sách')}
            </button>
          </div>
        }
      />

      {view === 'form' ? (
        <div className="card max-w-3xl">
          <LockBanner />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`${t('Tổ')} *`}>
              <select className="select" value={team} onChange={(e) => setTeam(e.target.value)} disabled={!auth.isAdmin}>
                {auth.isAdmin && <option value="">Chọn tổ báo công</option>}
                {(auth.isAdmin ? ref.teams.map((x) => x.code) : [auth.teamCode ?? '']).map((code) => (
                  <option key={code} value={code}>
                    {teamShort(code)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('Ngày')}>
              <input type="date" className="input" value={form.reportDate} onChange={(e) => set('reportDate', e.target.value || localISO())} />
            </Field>
            {quota > 1 && team && (
              <Field label="Phiếu báo công" className="sm:col-span-2">
                <select className="select" value={slot} onChange={(e) => pickSlot(e.target.value)}>
                  <option value="new">
                    + Tạo phiếu mới{sameDay.length >= quota ? ` (đã đủ ${sameDay.length}/${quota} phiếu, không tạo thêm được)` : ` (${sameDay.length + 1}/${quota})`}
                  </option>
                  {sameDay.map((r, i) => (
                    <option key={r.id} value={r.id}>
                      Sửa phiếu {i + 1}/{quota} · SL báo công {r.reportedQty}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={`${t('Vườn cạo chính')} *`}>
              <GardenPicker value={form.mainGarden ?? null} onChange={(g) => set('mainGarden', g as Garden)} />
            </Field>
            <Field label={t('VC tăng cây')}>
              <GardenPicker allowEmpty value={form.increaseGarden} onChange={(g) => set('increaseGarden', g)} />
            </Field>
            <Field label={t('Vườn bóc mủ')}>
              <GardenPicker allowEmpty value={form.peelGarden} onChange={(g) => set('peelGarden', g)} />
            </Field>
            <Field label={t('Vườn bôi KT')}>
              <GardenPicker allowEmpty value={form.stimulantGarden} onChange={(g) => set('stimulantGarden', g)} />
            </Field>
            <Field label={`${t('Tổng số PC')} (tự tính)`}>
              <input className="input" value={form.totalPc} readOnly />
            </Field>
            <Field label={t('Số PC chưa có CN')}>
              <input className="input" type="number" min={0} inputMode="numeric" placeholder="0" value={form.pcNoWorker} onChange={(e) => set('pcNoWorker', e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label={t('Số PC vắng')}>
              <input className="input" inputMode="numeric" value={form.absentPc} onChange={(e) => set('absentPc', e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label={t('Số PC cạo choàng')}>
              <input className="input" inputMode="numeric" value={form.crossPc} onChange={(e) => set('crossPc', e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label={`${t('SL báo công')} = Tổng − vắng − chưa có CN + cạo choàng`} error={valid ? null : workReportError(input)}>
              <input className="input text-lg font-extrabold text-brand" value={reported} readOnly />
            </Field>
            <Field label={t('Chế độ')}>
              <ConditionPicker value={form.condition} onChange={(c) => set('condition', c)} />
            </Field>
            <Field label={t('Lý do số phần nghỉ cạo')} className="sm:col-span-2">
              <textarea className="textarea" value={form.restReason} onChange={(e) => set('restReason', e.target.value)} />
            </Field>
          </div>
          {existing && workers && form.totalPc !== totalPc && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fff4e5] p-3 text-xs text-[#7a4f00]">
              Danh mục số phần cây của tổ đã thay đổi kể từ khi lập báo công này (hiện tại: {totalPc} PC).
              <button className="btn-sm btn border border-[#e7c48a] bg-white" onClick={() => setForm((f) => ({ ...f, totalPc }))}>
                Tính lại theo danh mục hiện tại
              </button>
            </div>
          )}
          {stale && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fff4e5] p-3 text-xs text-[#7a4f00]">
              Báo công này vừa được cập nhật từ thiết bị khác.
              <button className="btn-sm btn border border-[#e7c48a] bg-white" onClick={() => loadFrom(existing)}>
                Tải bản mới
              </button>
            </div>
          )}
          {err && <div className="mt-3 rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            {existing && <SyncBadge status={existing._status} error={existing._error} />}
            {existing && auth.can('work_reports.delete') && (
              <button className="btn-danger" onClick={() => void remove(existing)}>
                {t('Xóa')}
              </button>
            )}
            <button className="btn-primary" onClick={() => void submit()} disabled={!team || !valid}>
              {existing ? t('Lưu thay đổi') : t('Lưu báo công')}
            </button>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('Ngày')}</th>
                <th>{t('Tổ')}</th>
                <th>{t('Tổng số PC')}</th>
                <th>{t('SL báo công')}</th>
                <th>{t('Số PC vắng')}</th>
                <th>{t('Số PC cạo choàng')}</th>
                <th>{t('Chế độ')}</th>
                <th>{t('Lý do số phần nghỉ cạo')}</th>
              </tr>
            </thead>
            <tbody>
              {listRows.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer"
                  onClick={() => {
                    loadedKey.current = `${r.teamCode}|${r.reportDate}`;
                    setTeam(r.teamCode);
                    setForm((f) => ({ ...f, reportDate: r.reportDate }));
                    setSlot(r.id);
                    loadFrom(r);
                    setView('form');
                  }}
                >
                  <td className="font-bold whitespace-nowrap">
                    {formatDateVN(r.reportDate)} <SyncBadge status={r._status} error={r._error} />
                  </td>
                  <td>{teamShort(r.teamCode)}</td>
                  <td>{r.totalPc}</td>
                  <td className="font-extrabold text-brand">{r.reportedQty}</td>
                  <td>{r.absentPc}</td>
                  <td>{r.crossPc}</td>
                  <td>{r.condition ? t(r.condition) : '—'}</td>
                  <td className="max-w-xs truncate">{r.restReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {reports && !listRows.length && <Empty>Chưa có báo công.</Empty>}
        </div>
      )}
    </div>
  );
}
