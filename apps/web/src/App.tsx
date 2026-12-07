import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { Permission } from '@cs/shared';
import { Layout } from './components/Layout';
import { useAuth, useSession } from './lib/hooks';
import { isNative } from './lib/platform';
import { LoginPage } from './pages/Login';
import { UpdatePrompt } from './components/UpdatePrompt';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Workers = lazy(() => import('./pages/Workers'));
const WorkReports = lazy(() => import('./pages/WorkReports'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Weighing = lazy(() => import('./pages/Weighing'));
const Waiting = lazy(() => import('./pages/Waiting'));
const Delivery = lazy(() => import('./pages/Delivery'));
const ProductionDaily = lazy(() => import('./pages/ProductionDaily'));
const AttendanceMonth = lazy(() => import('./pages/AttendanceMonth'));
const ProductionMonth = lazy(() => import('./pages/ProductionMonth'));
const Accounts = lazy(() => import('./pages/Accounts'));
const MyAccount = lazy(() => import('./pages/MyAccount'));
const SyncCenter = lazy(() => import('./pages/SyncCenter'));
const Settings = lazy(() => import('./pages/Settings'));
const Drc = lazy(() => import('./pages/Drc'));

function Guard({ perm, children }: { perm?: Permission | Permission[]; children: ReactNode }) {
  const auth = useAuth();
  const perms = perm ? (Array.isArray(perm) ? perm : [perm]) : [];
  if (perms.length && !perms.some((p) => auth.can(p))) {
    return <div className="card text-sm">Bạn không có quyền truy cập chức năng này.</div>;
  }
  return <>{children}</>;
}

const Loading = () => <div className="empty">Đang tải…</div>;

/** Trang chủ theo vai trò: Phòng KHĐT chỉ có DRC (mockup V21). */
function Home() {
  const auth = useAuth();
  if (auth.role === 'station') return <Navigate to="/drc" replace />;
  return (
    <S>
      <Dashboard />
    </S>
  );
}

export function App() {
  const session = useSession();
  // Capacitor phục vụ app từ file cục bộ -> dùng HashRouter; web dùng BrowserRouter (Nginx fallback index.html)
  const Router = isNative ? HashRouter : BrowserRouter;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, []);

  if (session.status === 'loading') return slow ? <Loading /> : null;
  if (session.status !== 'authenticated') return <LoginPage />;

  return (
    <Router>
      <UpdatePrompt />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="workers" element={<S perm="workers.read"><Workers /></S>} />
          <Route path="work-reports" element={<S perm="work_reports.write"><WorkReports /></S>} />
          <Route path="attendance" element={<S perm="attendance.write"><Attendance /></S>} />
          <Route path="weighing" element={<S perm="latex.write"><Weighing /></S>} />
          <Route path="waiting" element={<S perm="latex.write"><Waiting /></S>} />
          <Route path="delivery" element={<S perm={['latex.write', 'reports.read']}><Delivery /></S>} />
          <Route path="delivery/:id" element={<S perm={['latex.write', 'reports.read']}><Delivery /></S>} />
          <Route path="reports/production-daily" element={<S perm="reports.read"><ProductionDaily /></S>} />
          <Route path="reports/attendance-month" element={<S perm="reports.read"><AttendanceMonth /></S>} />
          <Route path="reports/production-month" element={<S perm="reports.read"><ProductionMonth /></S>} />
          <Route path="drc" element={<S perm="drc.read"><Drc /></S>} />
          <Route path="settings" element={<S perm="settings.manage"><Settings /></S>} />
          <Route path="accounts" element={<S perm="users.manage"><Accounts /></S>} />
          <Route path="account" element={<S><MyAccount /></S>} />
          <Route path="sync" element={<S><SyncCenter /></S>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Router>
  );
}

function S({ perm, children }: { perm?: Permission | Permission[]; children: ReactNode }) {
  return (
    <Guard perm={perm}>
      <Suspense fallback={<Loading />}>{children}</Suspense>
    </Guard>
  );
}
