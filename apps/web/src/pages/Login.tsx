import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { NetworkError } from '@cs/sync-engine';
import { passwordSchema } from '@cs/shared';
import { useSession } from '../lib/hooks';
import { useI18n } from '../lib/i18n';
import { apiBase, isNative, setApiBase } from '../lib/platform';
import { DataOwnerError, http, login, logout } from '../lib/services';
import { errMsg, useConfirm } from '../components/ui';

const loginForm = z.object({ username: z.string().trim().min(1, 'Nhập tên đăng nhập'), password: z.string().min(1, 'Nhập mật khẩu') });
const setupForm = z
  .object({ username: z.string().trim().min(1, 'Nhập tên đăng nhập').max(60), password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Mật khẩu nhập lại không khớp' });
type SetupValues = z.infer<typeof setupForm>;

function friendly(e: unknown) {
  if (e instanceof NetworkError) return 'Không kết nối được máy chủ. Đăng nhập lần đầu cần có mạng.';
  return errMsg(e);
}

export function LoginPage() {
  const session = useSession();
  const { lang, setLang, t } = useI18n();
  const confirm = useConfirm();
  const [needsAdmin, setNeedsAdmin] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState(apiBase());
  const [showServer, setShowServer] = useState(isNative && !apiBase());
  const expired = session.status === 'expired' ? session : null;

  useEffect(() => {
    if (expired) return;
    http
      .request<{ needsAdmin: boolean }>('GET', '/v1/setup/status', undefined, { auth: false, timeoutMs: 8000 })
      .then((r) => setNeedsAdmin(r.needsAdmin))
      .catch(() => setNeedsAdmin(false));
  }, [expired, server]);

  const form = useForm<SetupValues>({
    resolver: zodResolver(needsAdmin ? setupForm : (loginForm as unknown as typeof setupForm)),
    defaultValues: { username: expired?.session.username ?? '', password: '', confirm: '' },
  });

  async function submit(v: SetupValues) {
    setError(null);
    try {
      await login(v.username, v.password, { setup: !!needsAdmin });
    } catch (e) {
      if (e instanceof DataOwnerError) {
        const ok = await confirm({
          title: 'Dữ liệu chưa đồng bộ của tài khoản khác',
          message: (
            <>
              Thiết bị này đang có <b>{e.pending}</b> thay đổi chưa đồng bộ của tài khoản <b>{e.ownerUsername}</b>. Đăng nhập tài khoản khác sẽ <b>xóa vĩnh viễn</b> các thay
              đổi đó. Nên đăng nhập lại bằng tài khoản <b>{e.ownerUsername}</b> để đồng bộ trước.
            </>
          ),
          confirmText: 'Xóa và đăng nhập',
          danger: true,
        });
        if (ok) {
          try {
            await login(v.username, v.password, { discardOtherUserData: true });
          } catch (e2) {
            setError(friendly(e2));
          }
        }
        return;
      }
      setError(friendly(e));
    }
  }

  async function signOutExpired() {
    const ok = await confirm({
      title: 'Đăng xuất',
      message: 'Đăng xuất sẽ xóa toàn bộ dữ liệu trên thiết bị, kể cả dữ liệu chưa đồng bộ. Tiếp tục?',
      confirmText: 'Đăng xuất',
      danger: true,
    });
    if (ok) await logout();
  }

  const errs = form.formState.errors;
  return (
    <div className="flex min-h-full items-center justify-center bg-brand-dark p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-5 flex flex-col items-center gap-2">
          <img src="/logo.png" alt="VRG — Tây Ninh Siêm Riệp" className="h-16" />
          <h1 className="text-lg font-extrabold text-brand-dark">{needsAdmin ? 'Tạo tài khoản Admin đầu tiên' : 'Cổng Siêm Riệp'}</h1>
        </div>

        {expired && <div className="mb-4 rounded-lg bg-[#fff4e5] p-3 text-xs font-semibold text-[#7a4f00]">{expired.reason}</div>}
        {needsAdmin && <div className="mb-4 rounded-lg bg-soft p-3 text-xs text-brand">Hệ thống chưa có tài khoản nào. Tạo tài khoản Admin (mật khẩu tối thiểu 8 ký tự).</div>}

        <form onSubmit={form.handleSubmit(submit)} className="space-y-3" noValidate>
          <label className="block">
            <span className="label">{t('Tên đăng nhập')}</span>
            <input className="input" autoComplete="username" autoCapitalize="none" {...form.register('username')} readOnly={!!expired} />
            {errs.username && <span className="text-xs text-danger">{errs.username.message}</span>}
          </label>
          <label className="block">
            <span className="label">{t('Mật khẩu')}</span>
            <input className="input" type="password" autoComplete={needsAdmin ? 'new-password' : 'current-password'} {...form.register('password')} />
            {errs.password && <span className="text-xs text-danger">{errs.password.message}</span>}
          </label>
          {needsAdmin && (
            <label className="block">
              <span className="label">Nhập lại mật khẩu</span>
              <input className="input" type="password" autoComplete="new-password" {...form.register('confirm')} />
              {errs.confirm && <span className="text-xs text-danger">{errs.confirm.message}</span>}
            </label>
          )}
          {error && <div className="rounded-lg bg-[#fdecea] p-3 text-sm font-semibold text-danger">{error}</div>}
          <button className="btn-primary w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Đang xử lý…' : needsAdmin ? 'Tạo Admin & đăng nhập' : t('Đăng nhập')}
          </button>
        </form>

        {expired && (
          <button className="btn-ghost mt-3 w-full" onClick={() => void signOutExpired()}>
            Đăng xuất và dùng tài khoản khác
          </button>
        )}

        <div className="mt-5 flex items-center justify-between text-xs">
          <button className="font-bold text-brand" onClick={() => setShowServer((x) => !x)}>
            Máy chủ
          </button>
          <button className="font-bold text-brand" onClick={() => setLang(lang === 'vi' ? 'km' : 'vi')}>
            {lang === 'vi' ? 'ភាសាខ្មែរ' : 'Tiếng Việt'}
          </button>
        </div>
        {showServer && (
          <div className="mt-3 space-y-2">
            <input className="input" placeholder={isNative ? 'https://caosu.example.com' : 'Để trống = cùng địa chỉ trang web'} value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" />
            <button
              className="btn-soft w-full"
              onClick={() => {
                setApiBase(server);
                setServer(apiBase());
                setNeedsAdmin(null);
              }}
            >
              Lưu địa chỉ máy chủ
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
