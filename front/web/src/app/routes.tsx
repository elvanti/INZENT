import { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { restoreSession } from '../features/auth';
import { localDeviceId } from '../features/security';
import { authApi } from '../platform/api';
import { SecurityPage } from '../pages/SecurityPage';
import { OrganizationPage } from '../pages/OrganizationPage';
import { sessionActions } from '../state/sessionSlice';
import { store, useAppSelector } from '../state/store';
import { AppLayout } from './AppLayout';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage';
import { ResetPasswordPage } from '../pages/ResetPasswordPage';
import { InvitePage } from '../pages/InvitePage';
import { SelectTenantPage } from '../pages/SelectTenantPage';
import { HomePage } from '../pages/HomePage';
import { CustomersPage } from '../pages/CustomersPage';
import { CustomerFormPage } from '../pages/CustomerFormPage';
import { CustomerDetailPage } from '../pages/CustomerDetailPage';
import { ClaimEditPage } from '../pages/ClaimEditPage';
import { ClaimDetailPage } from '../pages/ClaimDetailPage';
import { CoveragePage } from '../pages/CoveragePage';
import { ClaimsPage } from '../pages/ClaimsPage';
import { IndemnityPage } from '../pages/IndemnityCalcPage';
import { DisclosureToolPage } from '../pages/DisclosureToolPage';
import { InsurersListPage } from '../pages/InsurersListPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { SignPage } from '../pages/SignPage';
import { DevicesPage } from '../pages/DevicesPage';
import { DeviceAddPage } from '../pages/DeviceAddPage';
import { DeviceApprovePage } from '../pages/DeviceApprovePage';
import { LegalPage } from '../pages/LegalPage';
import { LegalConsentGate } from '../features/legal';

// 앱 시작 시 한 번: refresh 쿠키로 세션 복원(성공하면 authenticated, 아니면 anonymous).
// refresh는 1회용 회전이라 동시에 두 번 부르면 두 번째가 거절된다(409 superseded) — 개발 StrictMode의 effect 두 번 실행·
// 탭 동시 진입에서도 요청은 하나만 나가게 진행 중인 복원을 공유한다.
let restoring: Promise<void> | null = null;
// 일시 장애(네트워크·5xx)는 로그아웃이 아니라 잠시 뒤 다시 확인한다. 계속 실패하면 로그인 화면으로
const RESTORE_RETRIES = 3;
function bootstrapSession(attempt = 0): Promise<void> {
  restoring ??= restoreSession(authApi, localDeviceId)
    .then((r) => {
      store.dispatch(r ? sessionActions.setSession({ accessToken: r.token, me: r.me }) : sessionActions.clear());
    })
    .catch(() => {
      if (attempt + 1 >= RESTORE_RETRIES) store.dispatch(sessionActions.clear());
      else setTimeout(() => void bootstrapSession(attempt + 1), 2000 * (attempt + 1));
    })
    .finally(() => {
      restoring = null;
    });
  return restoring;
}

function useSessionBootstrap() {
  const status = useAppSelector((s) => s.session.status);
  useEffect(() => {
    if (status === 'unknown') void bootstrapSession();
  }, [status]);
}

function Loading() {
  return (
    <main role="status" aria-live="polite" style={{ padding: 'var(--space-6)' }}>
      불러오는 중…
    </main>
  );
}

// 인증 가드: 확인 중이면 대기, 미인증이면 /login, 약관 동의(재동의)가 필요하면 동의 화면(FN-070), 조직이 아직 없으면 조직 선택
function RequireAuth() {
  const status = useAppSelector((s) => s.session.status);
  const legalPending = useAppSelector((s) => s.session.me?.legalPending === true);
  const hasTenant = useAppSelector((s) => Boolean(s.session.me?.activeTenantId));
  const loggedOut = useAppSelector((s) => s.session.endedBy === 'logout');
  const location = useLocation();
  if (status === 'unknown') return <Loading />;
  if (status === 'anonymous')
    // 쿼리까지 돌아갈 주소로 둔다(/claims/new?customerId=… 의 고객 지정이 사라지지 않게)
    return (
      <Navigate to="/login" replace state={loggedOut ? undefined : { from: location.pathname + location.search }} />
    );
  if (legalPending) return <LegalConsentGate />;
  if (!hasTenant) return <Navigate to="/select-tenant" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

function PublicOnly() {
  const status = useAppSelector((s) => s.session.status);
  return status === 'unknown' ? <Loading /> : <Outlet />;
}

export function AppRoutes() {
  useSessionBootstrap();
  return (
    <Routes>
      {/* 고객용(로그인 없음, 세션 복원과 무관) */}
      <Route path="/sign" element={<SignPage />} />
      {/* 약관·처리방침·위탁(공개, FN-070) */}
      <Route path="/legal" element={<Navigate to="/legal/planner_terms" replace />} />
      <Route path="/legal/:type" element={<LegalPage />} />
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/invite" element={<InvitePage />} />
        <Route path="/select-tenant" element={<SelectTenantPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/new" element={<CustomerFormPage />} />
          <Route path="customers/:id" element={<CustomerDetailPage />} />
          <Route path="customers/:id/edit" element={<CustomerFormPage />} />
          <Route path="claims" element={<ClaimsPage />} />
          <Route path="claims/new" element={<ClaimEditPage />} />
          <Route path="claims/:id" element={<ClaimDetailPage />} />
          <Route path="claims/:id/edit" element={<ClaimEditPage />} />
          <Route path="coverage" element={<CoveragePage />} />
          <Route path="tools/indemnity" element={<IndemnityPage />} />
          <Route path="tools/disclosure" element={<DisclosureToolPage />} />
          <Route path="insurers" element={<InsurersListPage />} />
          <Route path="security" element={<SecurityPage />} />
          <Route path="security/devices" element={<DevicesPage />} />
          <Route path="security/devices/add" element={<DeviceAddPage />} />
          <Route path="security/devices/approve" element={<DeviceApprovePage />} />
          <Route path="organization" element={<OrganizationPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
