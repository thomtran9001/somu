import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { SyncEntity } from '@cs/shared';
import type { LocalConflict, OutboxItem } from '@cs/sync-engine';
import { Empty, errMsg, PageHeader, useConfirm } from '../components/ui';
import { useAuth, useSyncState } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { db, engine, reportConflictResolution, repo } from '../lib/services';
import { useToast } from '../lib/toast';

const ENTITY_LABEL: Record<SyncEntity, string> = { worker: 'Phần cây', work_report: 'Báo công', attendance_sheet: 'Chốt công', latex_slip: 'Sổ mủ', generated_note: 'Phiếu phát sinh', drc_measurement: 'Phiếu đo DRC' };
const FIELD_LABEL: Record<string, string> = {
  code: 'Mã', teamCode: 'Tổ', pc: 'Số PC', nameKhmer: 'Tên Khmer', nameLatin: 'Tên La tinh', citizenId: 'Số CCCD', companyCode: 'Công ty', responsibleGroup: 'Nhóm phụ trách', tappingRegime: 'Chế độ cạo', personnelNumber: 'Số thứ tự',
  reportDate: 'Ngày', mainGarden: 'Vườn cạo chính', increaseGarden: 'VC tăng cây', peelGarden: 'Vườn bóc mủ', stimulantGarden: 'Vườn bôi KT', totalPc: 'Tổng số PC', pcNoWorker: 'PC chưa có CN', absentPc: 'PC vắng', crossPc: 'PC cạo choàng', reportedQty: 'SL báo công', condition: 'Chế độ', restReason: 'Lý do',
  workDate: 'Ngày', workType: 'Loại công', garden: 'Vườn', note: 'Ghi chú', workerIds: 'Số phần cây', closedAt: 'Thời điểm chốt',
  slipDate: 'Ngày', deliveryCode: 'ID phiếu', vehicleCode: 'Mã xe', tripNo: 'Mã chuyến', latexType: 'Loại mủ', stimulant: 'Kích thích', pefc: 'PEFC', lines: 'Dòng chi tiết', noteDate: 'Ngày', lots: 'Dòng lô',
  measureDate: 'Ngày đo', sample: 'Mã mẫu', location: 'Địa điểm', method: 'Phương pháp', m1: 'm1', m2: 'm2', percent: 'DRC (%)', attempt: 'Lần đo',
};

function describe(entity: SyncEntity, d: Record<string, unknown> | null | undefined) {
  if (!d) return '(đã xóa)';
  switch (entity) {
    case 'worker': return `Tổ ${d.teamCode} · Phần cây số ${d.pc}`;
    case 'work_report': return `Tổ ${d.teamCode} · ${d.reportDate}`;
    case 'attendance_sheet': return `${d.teamCode ?? 'Tất cả tổ'} · ${d.workDate} · ${d.workType}`;
    case 'latex_slip': return `${d.deliveryCode} · ${d.slipDate}`;
    case 'generated_note': return `${d.code} · ${d.noteDate}`;
    case 'drc_measurement': return `Tổ ${d.sample} · ${d.measureDate} · lần ${d.attempt ?? '?'}`;
  }
}

function show(v: unknown): string {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === 'object') {
      const lines = v as Array<Record<string, unknown>>;
      const kg = lines.reduce((a, l) => a + (Number(l.kl100) || 0), 0);
      return `${lines.length} dòng · KL100 ${Math.round(kg * 100) / 100}`;
    }
    return `${v.length} mục`;
  }
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  return String(v);
}

function Compare({ entity, local, server }: { entity: SyncEntity; local: Record<string, unknown> | null; server: Record<string, unknown> | null }) {
  const keys = [...new Set([...Object.keys(local ?? {}), ...Object.keys(server ?? {})])].filter((k) => k !== 'id');
  return (
    <div className="table-wrap">
      <table className="tbl text-xs">
        <thead>
          <tr>
            <th>Trường</th>
            <th>Bản trên máy này</th>
            <th>Bản trên máy chủ</th>
          </tr>
        </thead>
        <tbody>
          {!local && <tr><td colSpan={3} className="font-bold text-danger">Máy này đã xóa bản ghi</td></tr>}
          {!server && <tr><td colSpan={3} className="font-bold text-danger">Bản ghi đã bị xóa trên máy chủ</td></tr>}
          {keys.map((k) => {
            const a = show(local?.[k]);
            const b = show(server?.[k]);
            const diff = JSON.stringify(local?.[k] ?? null) !== JSON.stringify(server?.[k] ?? null);
            return (
              <tr key={k} className={diff ? 'bg-[#fff4e5]' : ''}>
                <td className="font-bold">{FIELD_LABEL[k] ?? k}</td>
                <td className={diff ? 'font-bold' : ''}>{a}</td>
                <td className={diff ? 'font-bold' : ''}>{b}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="px-3 py-1 text-[11px] text-muted">{ENTITY_LABEL[entity]} — các dòng tô màu là khác nhau</div>
    </div>
  );
}

export default function SyncCenter() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const auth = useAuth();
  const s = useSyncState();
  const outbox = useLiveQuery(() => db.outbox.orderBy('seq').toArray(), []) as OutboxItem[] | undefined;
  const conflicts = useLiveQuery(() => db.conflicts.toArray(), []) as LocalConflict[] | undefined;
  const [busy, setBusy] = useState(false);
  const canResolve = auth.can('conflicts.resolve');

  async function resolve(c: LocalConflict, resolution: 'keep_server' | 'keep_local') {
    const ok = await confirm({
      message: resolution === 'keep_server' ? 'Bỏ thay đổi trên máy này và dùng bản trên máy chủ?' : 'Ghi đè bản trên máy chủ bằng bản trên máy này?',
      danger: resolution === 'keep_server',
    });
    if (!ok) return;
    try {
      await repo.resolveConflict(c.id, resolution);
      void reportConflictResolution(c.id, resolution);
      toast('Đã giải quyết xung đột');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  const failed = (outbox ?? []).filter((o) => o.status === 'failed');
  const pending = (outbox ?? []).filter((o) => o.status === 'pending' || o.status === 'syncing');
  const conflictItems = (conflicts ?? []).filter((c) => (outbox ?? []).some((o) => o.entityId === c.entityId && o.status === 'conflict'));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Đồng bộ"
        sub={
          <>
            {s.reachable ? 'Đã kết nối máy chủ' : 'Không kết nối được máy chủ'} · Lần đồng bộ gần nhất: {s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString('vi-VN') : 'chưa có'}
            {s.lastError && <span className="ml-1 text-danger">· {s.lastError}</span>}
          </>
        }
        actions={
          <button
            className="btn-primary"
            disabled={busy || s.syncing}
            onClick={async () => {
              setBusy(true);
              await engine.sync('manual').finally(() => setBusy(false));
            }}
          >
            {s.syncing ? 'Đang đồng bộ…' : t('Đồng bộ ngay')}
          </button>
        }
      />
      <div className="grid grid-cols-3 gap-3">
        <div className="card !p-3 text-center"><div className="text-xs font-bold text-muted">Chờ gửi</div><div className="text-2xl font-extrabold">{s.pending}</div></div>
        <div className="card !p-3 text-center"><div className="text-xs font-bold text-muted">Lỗi</div><div className="text-2xl font-extrabold text-danger">{s.failed}</div></div>
        <div className="card !p-3 text-center"><div className="text-xs font-bold text-muted">{t('Xung đột')}</div><div className="text-2xl font-extrabold text-danger">{s.conflict}</div></div>
      </div>

      <section>
        <h2 className="mb-2 font-extrabold text-brand-dark">{t('Xung đột')}</h2>
        {conflictItems.length ? (
          <div className="space-y-3">
            {conflictItems.map((c) => {
              const local = (c.localData ?? null) as Record<string, unknown> | null;
              const server = (c.serverRecord?.data ?? null) as Record<string, unknown> | null;
              return (
                <div key={c.id} className="card space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold">{ENTITY_LABEL[c.entity]} · {describe(c.entity, local ?? server)}</div>
                      <div className="text-xs text-muted">
                        {c.kind === 'duplicate_key' ? 'Máy chủ đã có bản ghi cùng khóa nghiệp vụ (do máy khác tạo)' : c.kind === 'deleted' ? 'Bản ghi đã bị xóa trên máy chủ' : 'Bản ghi đã được sửa ở nơi khác sau khi máy này tải về'}
                        {c.message && ` — ${c.message}`}
                      </div>
                    </div>
                  </div>
                  <Compare entity={c.entity} local={local} server={server} />
                  {canResolve ? (
                    <div className="flex flex-wrap justify-end gap-2">
                      <button className="btn-ghost" onClick={() => void resolve(c, 'keep_server')}>Giữ bản máy chủ</button>
                      <button className="btn-primary" onClick={() => void resolve(c, 'keep_local')}>{c.kind === 'duplicate_key' ? 'Ghi bản của tôi lên bản máy chủ' : 'Giữ bản của tôi'}</button>
                    </div>
                  ) : (
                    <div className="text-xs text-muted">Bạn không có quyền giải quyết xung đột. Liên hệ Admin.</div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="table-wrap"><Empty>Không có xung đột</Empty></div>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-extrabold text-brand-dark">Bị máy chủ từ chối</h2>
        {failed.length ? (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Loại</th><th>Bản ghi</th><th>Lý do</th><th>{t('Thao tác')}</th></tr></thead>
              <tbody>
                {failed.map((o) => (
                  <tr key={o.seq}>
                    <td>{ENTITY_LABEL[o.entity]} · {o.op === 'delete' ? 'xóa' : 'lưu'}</td>
                    <td>{describe(o.entity, o.payload as Record<string, unknown>)}</td>
                    <td className="text-danger">{o.lastError}</td>
                    <td className="whitespace-nowrap">
                      <button className="btn-soft btn-sm" onClick={() => void repo.retryFailed(o.entityId)}>Thử lại</button>{' '}
                      <button
                        className="btn-danger btn-sm"
                        onClick={async () => {
                          if (await confirm({ message: 'Bỏ thay đổi này và khôi phục bản trên máy chủ?', danger: true })) await repo.discardFailed(o.entity, o.entityId);
                        }}
                      >
                        Bỏ thay đổi
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-wrap"><Empty>Không có</Empty></div>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-extrabold text-brand-dark">Hàng đợi chờ gửi</h2>
        {pending.length ? (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>#</th><th>Loại</th><th>Bản ghi</th><th>Tạo lúc</th><th>Số lần thử</th><th>Lỗi gần nhất</th></tr></thead>
              <tbody>
                {pending.map((o) => (
                  <tr key={o.seq}>
                    <td>{o.seq}</td>
                    <td>{ENTITY_LABEL[o.entity]} · {o.op === 'delete' ? 'xóa' : 'lưu'} {o.status === 'syncing' && <span className="badge-partial">đang gửi</span>}</td>
                    <td>{describe(o.entity, o.payload as Record<string, unknown>)}</td>
                    <td className="text-xs">{new Date(o.createdAt).toLocaleString('vi-VN')}</td>
                    <td>{o.attempts}{o.attempts > 0 && o.nextAttemptAt > Date.now() && <span className="text-xs text-muted"> · thử lại lúc {new Date(o.nextAttemptAt).toLocaleTimeString('vi-VN')}</span>}</td>
                    <td className="max-w-xs truncate text-xs text-muted">{o.lastError}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-wrap"><Empty>Tất cả thay đổi đã được gửi</Empty></div>
        )}
      </section>
    </div>
  );
}
