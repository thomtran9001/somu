/**
 * Khai báo số phần cây (mockup V21 thay cho Khai báo nhân công).
 * Mỗi số phần cây = (tổ, số phần cạo) và có một hoặc nhiều dòng lô (sheet MASTER_DATA).
 */
import { useMemo, useRef, useState } from 'react';
import { compareTeam, GARDENS, localISO, TAPPING_REGIME_SUGGESTIONS, type Garden, type PlotLot } from '@cs/shared';
import { deletePlotRow, importPlots, savePlotRow } from '../data/domain';
import { Empty, errMsg, Field, Modal, PageHeader, SyncBadge, useConfirm } from '../components/ui';
import { exportXlsx, readRows } from '../lib/excel';
import { useAuth, useReference, useWorkers, type WorkerRow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { EXPORT_HEADER, rowsToPlots } from '../lib/plots';
import { useToast } from '../lib/toast';

const MAX_ROWS = 1500;

interface PlotRow {
  key: string;
  worker: WorkerRow;
  lot: PlotLot | null;
}
interface Draft {
  team: string;
  pc: string;
  lot: PlotLot;
  from?: { workerId: string };
}

const emptyLot = (): PlotLot => ({ id: crypto.randomUUID(), garden: null, lotId: '', lotName: '', age: null, trees: null, rows: '', mode: '', note: '' });

export default function Workers() {
  const auth = useAuth();
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const ref = useReference();
  const canManage = auth.can('workers.manage');
  const [team, setTeam] = useState<string>(auth.isAdmin ? '' : (auth.teamCode ?? ''));
  const [q, setQ] = useState('');
  const workers = useWorkers(team || null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out: PlotRow[] = [];
    for (const w of workers ?? []) {
      const lots: Array<PlotLot | null> = w.lots?.length ? w.lots : [null];
      for (const lot of lots) {
        const text = ['tổ ' + w.teamCode, 'pc ' + w.pc, String(w.pc), lot?.garden, lot?.lotId, lot?.lotName, lot?.mode, lot?.rows, lot?.note].join(' ').toLowerCase();
        if (!s || text.includes(s)) out.push({ key: w.id + (lot?.id ?? ''), worker: w, lot });
      }
    }
    return out;
  }, [workers, q]);
  const pcCount = new Set(rows.map((r) => r.worker.id)).size;
  const shown = rows.slice(0, MAX_ROWS);

  function openNew() {
    setEditing({ team: team || auth.teamCode || ref.teams[0]?.code || '', pc: '', lot: emptyLot() });
  }
  function openEdit(r: PlotRow) {
    setEditing({ team: r.worker.teamCode, pc: String(r.worker.pc), lot: r.lot ? { ...r.lot } : emptyLot(), from: { workerId: r.worker.id } });
  }

  async function doExport() {
    const data = rows.map(({ worker: w, lot: l }) => [w.pc, l?.mode ?? w.tappingRegime ?? '', w.teamCode, l?.garden ?? '', l?.lotId ?? '', l?.lotName ?? '', l?.age ?? null, l?.trees ?? null, l?.rows ?? '', l?.note ?? '']);
    await exportXlsx(`so-phan-cay-${localISO()}.xlsx`, [{ name: 'MASTER_DATA', header: EXPORT_HEADER, rows: data }]);
  }

  async function doImport(file: File) {
    try {
      const { plots, skipped } = rowsToPlots(await readRows(file));
      if (!plots.length) throw new Error('File không có dòng phần cây hợp lệ');
      const known = new Set(ref.teams.map((x) => x.code));
      const unknown = [...new Set(plots.map((p) => p.team))].filter((x) => known.size && !known.has(x));
      if (unknown.length) throw new Error(`Tổ không tồn tại: ${unknown.join(', ')}`);
      const teams = [...new Set(plots.map((p) => p.team))].sort(compareTeam);
      const pcs = new Set(plots.map((p) => p.team + '|' + p.pc)).size;
      const ok = await confirm({
        title: 'Import danh mục phần cây',
        message: (
          <div className="space-y-2 whitespace-pre-line">
            <p>
              Đọc được {plots.length} dòng ({pcs} số phần cây) của {teams.length} tổ: {teams.join(', ')}.
            </p>
            <p className="font-semibold">Danh mục phần cây hiện có của các tổ này sẽ được THAY THẾ bằng dữ liệu trong file. Tiếp tục?</p>
            {skipped.length > 0 && <p className="max-h-32 overflow-auto text-xs text-danger">Bỏ qua {skipped.length} dòng:{'\n' + skipped.slice(0, 30).join('\n')}</p>}
          </div>
        ),
        confirmText: 'Import',
      });
      if (!ok) return;
      const res = await importPlots(plots);
      toast(`Đã import ${res.lots} dòng phần cây`);
    } catch (e) {
      toast('Import lỗi: ' + errMsg(e), 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function remove(r: PlotRow) {
    const w = r.worker;
    const ok = await confirm({ message: `Xóa dòng Tổ ${w.teamCode} · PC ${w.pc}${r.lot?.lotName ? ' · Lô ' + r.lot.lotName : ''}?`, danger: true, confirmText: t('Xóa') });
    if (!ok) return;
    try {
      await deletePlotRow(w.id, r.lot?.id);
      toast('Đã xóa dòng phần cây');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  return (
    <div>
      <PageHeader
        title={t('Khai báo số phần cây')}
        sub="Danh mục số phần cây theo tổ (theo sheet MASTER_DATA), dùng làm nguồn cho Báo công, Chốt công và Sổ mủ."
        actions={
          canManage && (
            <>
              <button className="btn-ghost" onClick={() => fileRef.current?.click()}>
                {t('Import Excel')}
              </button>
              <button className="btn-ghost" onClick={() => void doExport()}>
                {t('Export Excel')}
              </button>
              <button className="btn-primary" onClick={openNew}>
                + {t('Thêm phần cây')}
              </button>
              <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv,.txt" className="hidden" onChange={(e) => e.target.files?.[0] && void doImport(e.target.files[0])} />
            </>
          )
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <select className="select w-40" aria-label={t('Tổ')} value={team} disabled={!auth.isAdmin} onChange={(e) => setTeam(e.target.value)}>
          {auth.isAdmin ? <option value="">{t('Tất cả tổ')}</option> : null}
          {(auth.isAdmin ? ref.teams.map((x) => x.code) : [auth.teamCode ?? '']).map((code) => (
            <option key={code} value={code}>
              {t('Tổ')} {code}
            </option>
          ))}
        </select>
        <input className="input max-w-sm flex-1" placeholder="🔎 Tìm số phần cây / lô / vườn / chế độ cạo" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('Tổ')}</th>
              <th>Số phần cạo</th>
              <th>{t('Chế độ cạo')}</th>
              <th>Vườn cạo</th>
              <th>ID Lô</th>
              <th>Tên Lô</th>
              <th>Tuổi cạo</th>
              <th>Số cây cạo</th>
              <th>Từ hàng - hàng</th>
              <th>{t('Ghi chú')}</th>
              {canManage && <th>{t('Thao tác')}</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key}>
                <td>{r.worker.teamCode}</td>
                <td className="font-bold tabular-nums whitespace-nowrap">
                  {r.worker.pc} <SyncBadge status={r.worker._status} error={r.worker._error} />
                </td>
                <td>{r.lot?.mode || '—'}</td>
                <td>{r.lot?.garden || '—'}</td>
                <td className="whitespace-nowrap">{r.lot?.lotId || '—'}</td>
                <td>{r.lot?.lotName || '—'}</td>
                <td className="tabular-nums">{r.lot?.age ?? '—'}</td>
                <td className="tabular-nums">{r.lot?.trees ?? '—'}</td>
                <td className="whitespace-nowrap">{r.lot?.rows || '—'}</td>
                <td>{r.lot?.note ?? ''}</td>
                {canManage && (
                  <td className="whitespace-nowrap">
                    <button className="btn-soft btn-sm" onClick={() => openEdit(r)}>
                      {t('Sửa')}
                    </button>{' '}
                    <button className="btn-danger btn-sm" onClick={() => void remove(r)}>
                      {t('Xóa')}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {workers && !rows.length && <Empty>{canManage ? 'Chưa có phần cây. Admin bấm Import Excel hoặc + Thêm phần cây.' : 'Chưa có phần cây.'}</Empty>}
      </div>
      <p className="mt-2 text-xs text-muted">
        {rows.length} dòng lô · {pcCount} số phần cây
        {rows.length > shown.length ? ` · đang hiện ${shown.length} dòng đầu, dùng ô tìm hoặc lọc tổ để xem tiếp` : ''}. Import Excel nhận file .xlsx (sheet MASTER_DATA) hoặc .csv với các cột: Số phần cạo, Tổ
        (nguồn), Vườn cạo, ID Lô, Tên Lô, Tuổi cạo, Số cây cạo, Từ hàng - hàng, Chế độ cạo, Ghi chú; cột Mã nhân viên, tên công nhân, CCCD, ngày sinh được bỏ qua.
      </p>
      {editing && <PlotModal key={editing.lot.id} init={editing} onClose={() => setEditing(null)} onSavedNew={(d) => setEditing({ team: d.team, pc: '', lot: emptyLot() })} />}
    </div>
  );
}

function PlotModal({ init, onClose, onSavedNew }: { init: Draft; onClose: () => void; onSavedNew: (d: Draft) => void }) {
  const t = useT();
  const toast = useToast();
  const ref = useReference();
  const [d, setD] = useState<Draft>(init);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isNew = !init.from;
  const setLot = <K extends keyof PlotLot>(k: K, v: PlotLot[K]) => setD((x) => ({ ...x, lot: { ...x.lot, [k]: v } }));
  const intOrNull = (v: string) => (v.trim() === '' ? null : Number(v.replace(/\D/g, '')));

  async function save(addNext: boolean) {
    setErr(null);
    setBusy(true);
    try {
      await savePlotRow({ team: d.team, pc: Number(d.pc), lot: d.lot, from: d.from });
      toast(isNew ? 'Đã thêm phần cây' : 'Đã cập nhật phần cây');
      if (addNext) onSavedNew(d);
      else onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? t('Thêm phần cây') : t('Sửa phần cây')}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            {t('Hủy')}
          </button>
          {isNew && (
            <button className="btn-soft" disabled={busy} onClick={() => void save(true)}>
              {t('Lưu & thêm mới')}
            </button>
          )}
          <button className="btn-primary" disabled={busy} onClick={() => void save(false)}>
            {t('Lưu phần cây')}
          </button>
        </>
      }
    >
      <p className="mb-3 rounded-lg bg-soft p-3 text-sm">Một phần cây có thể nằm trên nhiều lô: mỗi lô một dòng.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`${t('Tổ')} *`}>
          <select className="select" value={d.team} onChange={(e) => setD((x) => ({ ...x, team: e.target.value }))}>
            {ref.teams.map((x) => (
              <option key={x.code} value={x.code}>
                {t('Tổ')} {x.code}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Số phần cạo *">
          <input className="input" type="number" min={1} step={1} inputMode="numeric" placeholder="VD: 12" value={d.pc} onChange={(e) => setD((x) => ({ ...x, pc: e.target.value.replace(/\D/g, '') }))} />
        </Field>
        <Field label={t('Chế độ cạo')}>
          <input className="input" list="plot-mode-list" placeholder="VD: D3" value={d.lot.mode} onChange={(e) => setLot('mode', e.target.value)} />
        </Field>
        <Field label="Vườn cạo">
          <select className="select" value={d.lot.garden ?? ''} onChange={(e) => setLot('garden', (e.target.value || null) as Garden | null)}>
            <option value="">Chọn vườn</option>
            {GARDENS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="ID Lô">
          <input className="input" placeholder="VD: 5.16TS.N1.13.018" value={d.lot.lotId} onChange={(e) => setLot('lotId', e.target.value)} />
        </Field>
        <Field label="Tên Lô">
          <input className="input" placeholder="VD: B1" value={d.lot.lotName} onChange={(e) => setLot('lotName', e.target.value)} />
        </Field>
        <Field label="Tuổi cạo">
          <input className="input" type="number" min={0} inputMode="numeric" value={d.lot.age ?? ''} onChange={(e) => setLot('age', intOrNull(e.target.value))} />
        </Field>
        <Field label="Số cây cạo">
          <input className="input" type="number" min={0} inputMode="numeric" value={d.lot.trees ?? ''} onChange={(e) => setLot('trees', intOrNull(e.target.value))} />
        </Field>
        <Field label="Từ hàng - hàng">
          <input className="input" placeholder="VD: 1-8" value={d.lot.rows} onChange={(e) => setLot('rows', e.target.value)} />
        </Field>
        <Field label={t('Ghi chú')}>
          <input className="input" value={d.lot.note} onChange={(e) => setLot('note', e.target.value)} />
        </Field>
      </div>
      <datalist id="plot-mode-list">
        {TAPPING_REGIME_SUGGESTIONS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      {err && <div className="mt-3 rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
    </Modal>
  );
}
