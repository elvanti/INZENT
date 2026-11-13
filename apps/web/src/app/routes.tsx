import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { selectIsAuthenticated, useSessionStore } from '../state/session';
import { AppLayout } from './AppLayout';
import { LoginPage } from '../pages/LoginPage';
import { HomePage } from '../pages/HomePage';
import { CustomersPage } from '../pages/CustomersPage';
import { ClaimsNewPage } from '../pages/ClaimsNewPage';
import { CoveragePage } from '../pages/CoveragePage';
import { ClaimsPage } from '../pages/ClaimsPage';
import { NotFoundPage } from '../pages/NotFoundPage';

// 인증 가드(틀). 미인증이면 /login 으로 보낸다.
function RequireAuth() {
  const authed = useSessionStore(selectIsAuthenticated);
  const location = useLocation();
  if (!authed) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="claims" element={<ClaimsPage />} />
          <Route path="claims/new" element={<ClaimsNewPage />} />
          <Route path="coverage" element={<CoveragePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
