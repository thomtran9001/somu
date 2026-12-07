import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { passwordSchema } from '@cs/shared';
import { errMsg, Field, PageHeader, useConfirm } from '../components/ui';
import { useAuth, useSession, useSyncState } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { apiBase, deviceId, isNative } from '../lib/platform';
import { changePassword, engine, logout, offlineValidUntil } from '../lib/services';
import { useToast } from '../lib/toast';

export default function MyAccount() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const auth = useAuth();
  const session = useSession();
  const sync = useSyncState();
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = session.status === 'authenticated' ? session.session : null;

  async function submit() {
    setErr(null);
    const p = passwordSchema.safeParse(pw);
    if (!p.success) return setErr(p.error.issues[0]?.message ?? 'Mật khẩu không hợp lệ');
    if (pw !== pw2) return setErr('Mật khẩu nhập lại không khớp');
    setBusy(true);
    try {
      await changePassword(cur, pw);
      toast('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.');
      setCur('');
      setPw('');
      setPw2('');
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function doLogout() {
    await engine.sync('logout').catch(() => {});
    const st = engine.getState();
    const unsynced = st.pending + st.failed + st.conflict;
    const ok = await confirm({
      title: t('Đăng xuất'),
      message: unsynced ? (
        <>
          Còn <b>{unsynced}</b> thay đổi <b>chưa đồng bộ</b> lên máy chủ{!st.reachable && ' (đang ngoại tuyến)'}. Đăng xuất sẽ <b>xóa vĩnh viễn</b> các thay đổi này khỏi thiết bị.
          Nên kết nối mạng và đồng bộ trước.
        </>
      ) : (
        'Đăng xuất sẽ xóa dữ liệu đã tải về trên thiết bị này. Tiếp tục?'
      ),
      confirmText: unsynced ? 'Vẫn đăng xuất và xóa' : t('Đăng xuất'),
      danger: true,
    });
    if (!ok) return;
    await logout();
  }

  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Tài khoản của tôi" />
      <div className="card text-sm">
        <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <span className="text-muted">{t('Tên đăng nhập')}</span>
          <b>{auth.user?.username}</b>
          <span className="text-muted">Vai trò</span>
          <b>{auth.isAdmin ? 'Admin' : `Tài khoản tổ ${auth.teamCode ?? ''}`}</b>
          {s && (
            <>
              <span className="text-muted">Phiên offline hiệu lực đến</span>
              <b>{offlineValidUntil(s).toLocaleString('vi-VN')}</b>
            </>
          )}
          <span className="text-muted">Máy chủ</span>
          <b className="break-all">{apiBase() || window.location.origin}</b>
          <span className="text-muted">Mã thiết bị</span>
          <span className="font-mono text-xs break-all">{deviceId()}</span>
          <span className="text-muted">{t('Chưa đồng bộ')}</span>
          <b>{sync.pending + sync.failed + sync.conflict}</b>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-soft" onClick={() => nav('/sync')}>{t('Đồng bộ')}</button>
          <button className="btn-danger" onClick={() => void doLogout()}>{t('Đăng xuất')}</button>
        </div>
        {isNative && <p className="mt-2 text-xs text-muted">Đổi địa chỉ máy chủ: đăng xuất rồi chọn "Máy chủ" ở màn hình đăng nhập.</p>}
      </div>
      <div className="card">
        <h2 className="mb-3 font-extrabold text-brand-dark">{t('Đổi mật khẩu')}</h2>
        {!sync.reachable && <div className="mb-3 rounded-lg bg-[#fff4e5] p-2 text-xs text-[#7a4f00]">Đổi mật khẩu cần kết nối máy chủ.</div>}
        <div className="space-y-3">
          <Field label="Mật khẩu hiện tại">
            <input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
          </Field>
          <Field label="Mật khẩu mới (tối thiểu 8 ký tự)">
            <input className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          <Field label="Nhập lại mật khẩu mới">
            <input className="input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          </Field>
          {err && <div className="rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{err}</div>}
          <button className="btn-primary" disabled={busy || !sync.reachable} onClick={() => void submit()}>{t('Đổi mật khẩu')}</button>
        </div>
      </div>
    </div>
  );
}
