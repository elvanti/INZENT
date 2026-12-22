import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { AppShell, Button, navItems, useToast, type NavItem } from '@inzent/ui';
import { apiErrorOf, authApi } from '../platform/api';
import { ROLE_LABELS } from '../features/auth';
import { selectActiveMembership, sessionActions } from '../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../state/store';

// ui 기본 경로와 web 라우트가 다른 항목만 덮어쓴다.
const HREF: Record<string, string> = {
  org: '/organization',
  calc: '/tools/indemnity',
};
const NAV: NavItem[] = navItems.map((i) => (HREF[i.key] ? { ...i, href: HREF[i.key]! } : i));

export function AppLayout() {
  const dispatch = useAppDispatch();
  const me = useAppSelector((s) => s.session.me);
  const active = useAppSelector(selectActiveMembership);
  const { pathname, search } = useLocation();
  // 상담 기록·일정·실적 메뉴는 내 페이지의 탭이라 탭까지 넘긴다(탭이 없으면 첫 탭)
  const activeHref =
    pathname === '/my' ? `/my?tab=${new URLSearchParams(search).get('tab') ?? 'consultations'}` : pathname;
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const logout = async () => {
    setBusy(true);
    try {
      await authApi.logout();
    } catch (e) {
      // 서버 쪽 실패여도 이 기기의 세션은 지운다(쿠키는 다음 로그인 때 교체)
      toast.show({ tone: 'warning', title: apiErrorOf(e).message });
    } finally {
      // 명시적 로그아웃은 돌아갈 곳을 남기지 않는다(가드가 지금 화면을 기억하지 않게 'logout'으로 표시)
      dispatch(sessionActions.clear('logout'));
      navigate('/login', { replace: true });
      setBusy(false);
    }
  };

  return (
    <AppShell
      items={NAV}
      role={active?.role ?? ''}
      activeHref={activeHref}
      renderLink={({ href, children, ...p }) => (
        <Link to={href} {...p}>
          {children}
        </Link>
      )}
      userName={me?.user.name ?? ''}
      orgName={active ? `${active.tenantName} · ${ROLE_LABELS[active.role]}` : undefined}
      logoutSlot={
        <>
          {me && me.memberships.length > 1 ? (
            <Button variant="ghost" onClick={() => navigate('/select-tenant', { state: { from: pathname } })}>
              조직 바꾸기
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => navigate('/my?tab=profile')}>
            프로필·명함
          </Button>
          <Button variant="ghost" loading={busy} onClick={() => void logout()}>
            로그아웃
          </Button>
        </>
      }
    >
      <Outlet />
    </AppShell>
  );
}
