import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { pcRangeText } from '@cs/shared';
import { useAuth, useSession, useSyncState } from '../lib/hooks';
import { useI18n } from '../lib/i18n';
import { engine, offlineValidUntil } from '../lib/services';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  show?: (a: ReturnType<typeof useAuth>) => boolean;
}
interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: 'Tổng quan', items: [{ to: '/', label: 'Tổng quan', icon: '◎', show: (a) => a.role !== 'station' }] },
  { label: 'Phần cây', items: [{ to: '/workers', label: 'Khai báo số phần cây', icon: '🌳', show: (a) => a.can('workers.read') }] },
  {
    label: 'Chấm công',
    items: [
      { to: '/work-reports', label: 'Báo công', icon: '📝', show: (a) => a.can('work_reports.write') },
      { to: '/attendance', label: 'Chốt công', icon: '✅', show: (a) => a.can('attendance.write') },
    ],
  },
  {
    label: 'Sản lượng',
    items: [
      { to: '/weighing', label: 'Sổ mủ', icon: '⚖', show: (a) => a.can('latex.write') },
      { to: '/waiting', label: 'Mủ chờ xe', icon: '⏳', show: (a) => a.can('latex.write') },
    ],
  },
  { label: 'Vận chuyển', items: [{ to: '/delivery', label: 'Phiếu giao nhận', icon: '🚚', show: (a) => a.can('latex.write') || a.can('reports.read') }] },
  {
    label: 'Báo cáo',
    items: [
      { to: '/reports/production-daily', label: 'BC sản lượng', icon: '📊', show: (a) => a.can('reports.read') },
      { to: '/reports/attendance-month', label: 'BC chấm công tháng', icon: '🗓', show: (a) => a.can('reports.read') },
      { to: '/reports/production-month', label: 'BC sản lượng tháng', icon: '📈', show: (a) => a.can('reports.read') },
    ],
  },
  { label: 'Kiểm nghiệm', items: [{ to: '/drc', label: 'DRC', icon: '🧪', show: (a) => a.can('drc.read') }] },
  { label: 'Quản trị', items: [{ to: '/settings', label: 'Cấu hình', icon: '⚙️', show: (a) => a.can('settings.manage') }] },
];

/** Thanh điều hướng dưới (điện thoại) — mockup V21: 5 mục, lọc theo quyền. */
const BOTTOM: NavItem[] = [
  { to: '/work-reports', label: 'Báo công', icon: '📝', show: (a) => a.can('work_reports.write') },
  { to: '/attendance', label: 'Chốt công', icon: '✅', show: (a) => a.can('attendance.write') },
  { to: '/weighing', label: 'Sổ mủ', icon: '⚖', show: (a) => a.can('latex.write') },
  { to: '/waiting', label: 'Mủ chờ xe', icon: '⏳', show: (a) => a.can('latex.write') },
  { to: '/delivery', label: 'Phiếu giao nhận', icon: '🚚', show: (a) => a.can('latex.write') || a.can('reports.read') },
  { to: '/drc', label: 'DRC', icon: '🧪', show: (a) => a.role === 'station' },
];

export function SyncIndicator() {
  const s = useSyncState();
  const nav = useNavigate();
  const { t } = useI18n();
  const unsynced = s.pending + s.failed + s.conflict;
  let cls = 'bg-white/15 text-white';
  let text = t('Đã đồng bộ');
  if (!s.reachable) {
    cls = 'bg-[#a56b00] text-white';
    text = t('Đang ngoại tuyến');
  } else if (s.conflict || s.failed) {
    cls = 'bg-danger text-white';
    text = `${s.conflict ? `${s.conflict} ${t('Xung đột')}` : ''}${s.conflict && s.failed ? ' · ' : ''}${s.failed ? `${s.failed} lỗi` : ''}`;
  } else if (s.syncing) text = 'Đang đồng bộ…';
  else if (s.pending) text = `${s.pending} ${t('Chưa đồng bộ').toLowerCase()}`;
  return (
    <button onClick={() => nav('/sync')} className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${cls}`} title={s.lastError ?? undefined}>
      <span className={`h-2 w-2 rounded-full ${s.reachable ? (s.syncing ? 'animate-pulse bg-[#8fd3ad]' : 'bg-[#8fd3ad]') : 'bg-white'}`} />
      <span className={unsynced || !s.reachable || s.syncing ? '' : 'hidden sm:inline'}>{text}</span>
    </button>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuth();
  const { t } = useI18n();
  return (
    <nav className="flex flex-col gap-4 p-3">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.show || i.show(auth));
        if (!items.length) return null;
        return (
          <div key={g.label}>
            <div className="px-3 pb-1 text-[11px] font-extrabold tracking-wide text-[#9cc9b0] uppercase">{t(g.label)}</div>
            {items.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.to === '/'}
                onClick={onNavigate}
                className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-bold ${isActive ? 'bg-white text-brand-dark' : 'text-[#d8f3e3] hover:bg-white/10'}`}
              >
                <span className="w-5 text-center" aria-hidden>
                  {i.icon}
                </span>
                {t(i.label)}
              </NavLink>
            ))}
          </div>
        );
      })}
      <div>
        <div className="px-3 pb-1 text-[11px] font-extrabold tracking-wide text-[#9cc9b0] uppercase">Hệ thống</div>
        <NavLink to="/sync" onClick={onNavigate} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-bold ${isActive ? 'bg-white text-brand-dark' : 'text-[#d8f3e3] hover:bg-white/10'}`}>
          <span className="w-5 text-center">⟳</span>
          {t('Đồng bộ')}
        </NavLink>
        {auth.can('users.manage') && (
          <NavLink to="/accounts" onClick={onNavigate} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-bold ${isActive ? 'bg-white text-brand-dark' : 'text-[#d8f3e3] hover:bg-white/10'}`}>
            <span className="w-5 text-center">🔐</span>
            {t('Quản lý tài khoản')}
          </NavLink>
        )}
        <NavLink to="/account" onClick={onNavigate} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-bold ${isActive ? 'bg-white text-brand-dark' : 'text-[#d8f3e3] hover:bg-white/10'}`}>
          <span className="w-5 text-center">👤</span>
          Tài khoản của tôi
        </NavLink>
      </div>
    </nav>
  );
}

function OfflineBanner() {
  const s = useSyncState();
  const session = useSession();
  if (s.reachable) return null;
  const until = session.status === 'authenticated' ? offlineValidUntil(session.session) : null;
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-[#fff4e5] px-4 py-2 text-xs font-semibold text-[#7a4f00]">
      <span>
        Không kết nối được máy chủ — dữ liệu được lưu trên máy và tự đồng bộ khi có mạng.
        {until && ` Phiên offline còn hiệu lực đến ${until.toLocaleString('vi-VN')}.`}
      </span>
      <button className="btn-sm btn border border-[#e7c48a] bg-white" onClick={() => void engine.sync('manual')}>
        Thử lại
      </button>
    </div>
  );
}

export function Layout({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { lang, setLang, t } = useI18n();
  const auth = useAuth();
  const loc = useLocation();
  const bottom = BOTTOM.filter((i) => !i.show || i.show(auth));
  return (
    <div className="flex min-h-full">
      {/* Sidebar desktop */}
      <aside className="no-print sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto bg-brand-dark lg:block">
        <div className="flex items-center gap-2 border-b border-white/10 p-4">
          <img src="/logo.png" alt="" className="h-9 rounded bg-white px-1.5 py-1" />
          <div className="text-sm leading-tight font-extrabold text-white">
            Cổng Siêm Riệp
            <div className="text-[11px] font-semibold text-[#9cc9b0]">Field Operation</div>
          </div>
        </div>
        <SideNav />
      </aside>

      {/* Drawer mobile */}
      {open && (
        <div className="no-print fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-72 max-w-[85vw] overflow-y-auto bg-brand-dark pt-[env(safe-area-inset-top)]" onClick={(e) => e.stopPropagation()}>
            <SideNav onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 bg-brand pt-[env(safe-area-inset-top)] text-white shadow">
          <div className="flex min-h-14 items-center gap-2 px-3 sm:px-5">
            <button className="btn-sm btn text-white lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">
              ☰
            </button>
            <div className="min-w-0 flex-1 truncate text-sm font-extrabold">
              {auth.user?.username}
              <span className="ml-2 font-semibold text-[#cfeedd]">
                {auth.role === 'admin'
                  ? 'Admin'
                  : auth.role === 'station'
                    ? 'Phòng KHĐT · DRC'
                    : auth.teamCode
                      ? `${t('Tổ')} ${auth.teamCode} · ${auth.role === 'group' ? 'Nhóm trưởng' : 'Tổ trưởng'} · ${pcRangeText(auth.pcFrom, auth.pcTo)}`
                      : ''}
              </span>
            </div>
            <SyncIndicator />
            <button className="btn-sm btn bg-white/15 text-white" onClick={() => setLang(lang === 'vi' ? 'km' : 'vi')} aria-label="Đổi ngôn ngữ">
              {lang === 'vi' ? 'VI' : 'KM'}
            </button>
          </div>
        </header>
        <OfflineBanner />
        <main key={loc.pathname} className="mx-auto w-full max-w-[1400px] flex-1 px-3 py-4 pb-24 sm:px-5 lg:pb-8">
          {children ?? <Outlet />}
        </main>
        {/* Bottom nav mobile */}
        <nav
          className="no-print fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, bottom.length)}, minmax(0, 1fr))` }}
        >
          {bottom.map((i) => (
            <NavLink key={i.to} to={i.to} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-[10px] leading-tight font-bold ${isActive ? 'text-brand' : 'text-muted'}`}>
              <span className="text-lg leading-none" aria-hidden>
                {i.icon}
              </span>
              {t(i.label)}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
