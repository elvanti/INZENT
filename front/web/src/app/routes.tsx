import { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import {
  restoreSession,
  LinkedAccountsPanel,
  LoginPage,
  OAuthCallbackPage,
  SignupPage,
  JoinPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  InvitePage,
  SelectTenantPage,
} from '../features/auth';
import { InvoicePage, PaymentCompletePage, PlansPage } from '../features/billing';
import { BinderPage } from '../features/binder';
import { ClaimsPage, ClaimDetailPage, ClaimEditPage } from '../features/claims';
import { CouponPurchaseCompletePage, CouponPurchasePage } from '../features/coupons';
import { CoveragePage } from '../features/coverage-analysis';
import { CustomersPage, CustomerDetailPage, CustomerFormPage, CustomerImportPage } from '../features/customers';
import { MyPage } from '../features/sales';
import { DevicesPage, DeviceAddPage, DeviceApprovePage } from '../features/devices';
import { DisclosurePage } from '../features/disclosure';
import { HomePage } from '../features/home';
import { IndemnityCalcPage } from '../features/indemnity-calc';
import { SimpleInterestPage } from '../features/simple-interest';
import {
  DiseaseSearchPage,
  DrugSearchPage,
  HospitalSearchPage,
  PharmacySearchPage,
} from '../features/reference-search';
import { CaregiverPage } from '../features/caregiver';
import { InsurersPage } from '../features/insurers';
import { LegalConsentGate, LegalPage } from '../features/legal';
import { OrganizationPage } from '../features/org';
import { KeyLossLinkPage, localDeviceId, SecurityPage } from '../features/security';
import { SignPage } from '../features/sign';
import { UnclaimedPublicPage } from '../features/unclaimed';
import { PlannerCardPage } from '../features/profile';
import { UnclaimedRedirect, renderCustomerActions, renderCustomerTabs } from './CustomerTabs';
import { NotFoundPage } from './NotFoundPage';
import { authApi } from '../platform/api';
import { sessionActions } from '../state/sessionSlice';
import { store, useAppSelector } from '../state/store';
import { AppLayout } from './AppLayout';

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
    <main role="status" aria-live="polite" style={{ padding: 'var(--padding-24)' }}>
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
      <Route path="/unclaimed" element={<UnclaimedPublicPage />} />
      <Route path="/card/:slug" element={<PlannerCardPage />} />
      {/* 기기 분실 선언·취소 메일 링크(로그인 여부와 무관, 0076) */}
      <Route path="/key-loss" element={<KeyLossLinkPage mode="declare" />} />
      <Route path="/key-loss/cancel" element={<KeyLossLinkPage mode="cancel" />} />
      {/* 약관·처리방침·위탁(공개, FN-070) */}
      <Route path="/legal" element={<Navigate to="/legal/planner_terms" replace />} />
      <Route path="/legal/:type" element={<LegalPage />} />
      {/* 소셜 로그인 업체에서 돌아오는 곳(로그인·연동 모두). 세션 복원을 스스로 기다린다 */}
      <Route path="/auth/callback/:provider" element={<OAuthCallbackPage />} />
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/join" element={<JoinPage />} />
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
          <Route path="customers/import" element={<CustomerImportPage />} />
          <Route
            path="customers/:id"
            element={<CustomerDetailPage renderTabs={renderCustomerTabs} renderActions={renderCustomerActions} />}
          />
          <Route path="customers/:id/edit" element={<CustomerFormPage />} />
          <Route path="customers/:id/unclaimed" element={<UnclaimedRedirect />} />
          <Route path="my" element={<MyPage />} />
          {/* 따로 있던 상담·일정·실적 화면의 옛 주소 → 내 페이지 탭 */}
          <Route path="consultations" element={<Navigate to="/my?tab=consultations" replace />} />
          <Route path="schedule" element={<Navigate to="/my?tab=schedule" replace />} />
          <Route path="performance" element={<Navigate to="/my?tab=performance" replace />} />
          <Route path="claims" element={<ClaimsPage />} />
          <Route path="claims/new" element={<ClaimEditPage />} />
          <Route path="claims/:id" element={<ClaimDetailPage />} />
          <Route path="claims/:id/edit" element={<ClaimEditPage />} />
          <Route path="coverage" element={<CoveragePage />} />
          <Route path="tools/indemnity" element={<IndemnityCalcPage />} />
          <Route path="tools/disclosure" element={<DisclosurePage />} />
          <Route path="tools/interest" element={<SimpleInterestPage />} />
          <Route path="tools/disease" element={<DiseaseSearchPage />} />
          <Route path="tools/drug" element={<DrugSearchPage />} />
          <Route path="tools/hospital" element={<HospitalSearchPage />} />
          <Route path="tools/pharmacy" element={<PharmacySearchPage />} />
          <Route path="tools/caregiver" element={<CaregiverPage />} />
          <Route path="insurers" element={<InsurersPage />} />
          <Route path="security" element={<SecurityPage extra={<LinkedAccountsPanel />} />} />
          <Route path="security/devices" element={<DevicesPage />} />
          <Route path="security/devices/add" element={<DeviceAddPage />} />
          <Route path="security/devices/approve" element={<DeviceApprovePage />} />
          <Route path="organization" element={<OrganizationPage />} />
          <Route path="binder" element={<BinderPage />} />
          <Route path="billing" element={<PlansPage />} />
          <Route path="billing/invoice" element={<InvoicePage />} />
          <Route path="billing/complete" element={<PaymentCompletePage />} />
          <Route path="coupons" element={<CouponPurchasePage />} />
          <Route path="coupons/complete" element={<CouponPurchaseCompletePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
