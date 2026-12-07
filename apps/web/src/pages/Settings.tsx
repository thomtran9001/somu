/**
 * Cấu hình (mockup V21, chỉ Admin): số phiếu tối đa mỗi tổ được tạo trong 1 ngày và
 * khung giờ mở form báo công / chốt công. Lưu trên máy chủ (PUT /v1/settings, cần mạng).
 */
import { useEffect, useState } from 'react';
import { appSettingsSchema, QUOTA_KIND_LABEL, QUOTA_KINDS, type AppSettings, type QuotaKind } from '@cs/shared';
import { NetworkError } from '@cs/sync-engine';
import { errMsg, PageHeader } from '../components/ui';
import { useReference, useSettings, useSyncState } from '../lib/hooks';
import { http, loadReference } from '../lib/services';
import { useToast } from '../lib/toast';

type Draft = Record<string, Record<QuotaKind, string>>; // '' = dòng Mặc định

export default function Settings() {
  const toast = useToast();
  const ref = useReference();
  const sync = useSyncState();
  const current = useSettings();
  const [draft, setDraft] = useState<Draft>({});
  const [enabled, setEnabled] = useState(true);
  const [windows, setWindows] = useState<Array<{ from: string; to: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  function fill(s: AppSettings) {
    const d: Draft = { '': Object.fromEntries(QUOTA_KINDS.map((k) => [k, String(s.quota.default[k])])) as Record<QuotaKind, string> };
    for (const tm of ref.teams) d[tm.code] = Object.fromEntries(QUOTA_KINDS.map((k) => [k, s.quota.teams[tm.code]?.[k] ? String(s.quota.teams[tm.code][k]) : ''])) as Record<QuotaKind, string>;
    setDraft(d);
    setEnabled(s.lock.enabled);
    setWindows(s.lock.windows.map((w) => ({ ...w })));
  }

  // Lấy bản mới nhất từ máy chủ; offline thì dùng bản đã lưu trên máy
  useEffect(() => {
    if (loaded || !ref.teams.length) return;
    setLoaded(true);
    fill(current);
    http
      .request<AppSettings>('GET', '/v1/settings')
      .then(fill)
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.teams.length]);

  const setCell = (team: string, k: QuotaKind, v: string) => setDraft((d) => ({ ...d, [team]: { ...d[team], [k]: v.replace(/[^\d]/g, '') } }));

  async function save() {
    const next: AppSettings = { quota: { default: { report: 1, main: 1, increase: 1, return: 1 }, teams: {} }, lock: { enabled, windows: [] } };
    for (const [team, row] of Object.entries(draft))
      for (const k of QUOTA_KINDS) {
        const raw = (row[k] ?? '').trim();
        if (raw === '') {
          if (!team) return toast('Dòng Mặc định phải có đủ số phiếu', 'error');
          continue;
        }
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1) return toast('Số phiếu phải là số nguyên từ 1 trở lên', 'error');
        if (team) (next.quota.teams[team] ??= {})[k] = n;
        else next.quota.default[k] = n;
      }
    for (const w of windows) {
      if (!w.from || !w.to) return toast('Nhập đủ giờ bắt đầu và kết thúc cho mỗi khung giờ', 'error');
      if (w.from === w.to) return toast('Giờ bắt đầu và kết thúc không được trùng nhau', 'error');
      next.lock.windows.push({ from: w.from, to: w.to });
    }
    const p = appSettingsSchema.safeParse(next);
    if (!p.success) return toast(p.error.issues[0]?.message ?? 'Cấu hình không hợp lệ', 'error');
    setBusy(true);
    try {
      const saved = await http.request<AppSettings>('PUT', '/v1/settings', p.data);
      await loadReference();
      fill(saved ?? p.data);
      toast('Đã lưu cấu hình');
    } catch (e) {
      toast(e instanceof NetworkError ? 'Cần kết nối máy chủ để lưu cấu hình' : errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const rows: Array<[string, string]> = [['', 'Mặc định'], ...ref.teams.map((x) => [x.code, `Tổ ${x.code}`] as [string, string])];
  return (
    <div>
      <PageHeader
        title="Cấu hình"
        sub="Admin điều chỉnh số phiếu mỗi tổ được tạo trong 1 ngày và khung giờ mở form báo công / chốt công."
        actions={
          <button className="btn-primary" disabled={busy || !sync.reachable} onClick={() => void save()}>
            Lưu cấu hình
          </button>
        }
      />
      {!sync.reachable && <div className="mb-3 rounded-lg bg-[#fff4e5] p-3 text-sm text-[#7a4f00]">Cần kết nối máy chủ để lưu cấu hình. Đang hiển thị bản đã lưu trên máy.</div>}
      <div className="card">
        <h2 className="font-extrabold text-brand-dark">Số phiếu tối đa mỗi tổ được tạo trong 1 ngày</h2>
        <p className="mb-3 text-xs text-muted">Ô để trống ở dòng tổ = dùng giá trị của dòng Mặc định.</p>
        <div className="table-wrap max-h-[60vh] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Tổ</th>
                {QUOTA_KINDS.map((k) => (
                  <th key={k}>{QUOTA_KIND_LABEL[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([team, label]) => (
                <tr key={team || '__default'}>
                  <td className={team ? '' : 'font-extrabold'}>{label}</td>
                  {QUOTA_KINDS.map((k) => (
                    <td key={k}>
                      <input
                        className="input max-w-[150px]"
                        inputMode="numeric"
                        aria-label={`${label} · ${QUOTA_KIND_LABEL[k]}`}
                        value={draft[team]?.[k] ?? ''}
                        placeholder={team ? `Mặc định (${draft['']?.[k] || 1})` : ''}
                        onChange={(e) => setCell(team, k, e.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card mt-4">
        <h2 className="font-extrabold text-brand-dark">Khung giờ mở form báo công / chốt công</h2>
        <p className="mb-3 text-xs text-muted">
          Ngoài các khung giờ này, tài khoản tổ không lưu được báo công và chốt công. Admin không bị giới hạn. Ví dụ: 00:00–08:00 và 11:00–15:00 nghĩa là khóa từ 8h, mở lại 11h đến 15h. Giờ được kiểm tra
          theo đồng hồ của thiết bị lúc bấm lưu.
        </p>
        <label className="mb-3 flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="h-5 w-5 accent-brand" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Bật khóa giờ báo công / chốt công
        </label>
        <div className="space-y-2">
          {windows.map((w, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span>Mở từ</span>
              <input type="time" className="input max-w-[140px]" value={w.from} aria-label={`Khung ${i + 1} mở từ`} onChange={(e) => setWindows((ws) => ws.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
              <span>đến</span>
              <input type="time" className="input max-w-[140px]" value={w.to} aria-label={`Khung ${i + 1} đến`} onChange={(e) => setWindows((ws) => ws.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
              <button className="btn-danger btn-sm" onClick={() => setWindows((ws) => ws.filter((_, j) => j !== i))}>
                Xóa
              </button>
            </div>
          ))}
          {!windows.length && <p className="text-sm text-muted">Chưa có khung giờ nào (khi bật khóa, tài khoản tổ sẽ không lưu được).</p>}
        </div>
        <button className="btn-soft btn-sm mt-3" disabled={windows.length >= 10} onClick={() => setWindows((ws) => [...ws, { from: '', to: '' }])}>
          + Thêm khung giờ
        </button>
      </div>
    </div>
  );
}
