import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { AppShell, Button, navItems, useToast, type NavItem } from '@bozone/ui';
import { apiErrorOf, authApi } from '../platform/api';
import { ROLE_LABELS } from '../features/auth';
import { selectActiveMembership, sessionActions } from '../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../state/store';

// 화면이 아직 없는 메뉴는 숨긴다(계산기·고지의무·보험사 목록). 조직 화면 경로는 /organization.
const HIDDEN = new Set(['calc', 'disclosure', 'insurers']);
const NAV: NavItem[] = navItems
  .filter((i) => !HIDDEN.has(i.key))
  .map((i) => (i.key === 'org' ? { ...i, href: '/organization' } : i));

export function AppLayout() {
  const dispatch = useAppDispatch();
  const me = useAppSelector((s) => s.session.me);
  const active = useAppSelector(selectActiveMembership);
  const { pathname } = useLocation();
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
      brand="bozone"
      items={NAV}
      role={active?.role ?? ''}
      activeHref={pathname}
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
