import { Navigate, Outlet, Route, Routes } from 'react-router';
import { useSessionBootstrap } from '../app/session';
import { useAppSelector } from '../state/store';
import { Shell } from './shell/Shell';
import { ClaimsPage } from './pages/ClaimsPage';
import { CustomersPage } from './pages/CustomersPage';
import { HomePage } from './pages/HomePage';
import { LaterPage } from './pages/LaterPage';
import { SchedulePage } from './pages/SchedulePage';
import { ConsultationsPage } from './pages/ConsultationsPage';
import { GatePage } from './pages/GatePage';

// 로그인·약관·조직 고르기는 아직 v1 화면에서 한다(같은 출처라 세션을 같이 쓴다)
function RequireAuth() {
  const status = useAppSelector((s) => s.session.status);
  const legalPending = useAppSelector((s) => s.session.me?.legalPending === true);
  const hasTenant = useAppSelector((s) => Boolean(s.session.me?.activeTenantId));
  if (status === 'unknown') return <GatePage kind="loading" />;
  if (status === 'anonymous') return <GatePage kind="login" />;
  if (legalPending || !hasTenant) return <GatePage kind="setup" />;
  return <Outlet />;
}

export function V2Routes() {
  useSessionBootstrap();
  return (
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<Shell />}>
          <Route index element={<HomePage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="claims" element={<ClaimsPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="consultations" element={<ConsultationsPage />} />
          <Route path="performance" element={<LaterPage title="실적" v1Path="/my?tab=performance" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
