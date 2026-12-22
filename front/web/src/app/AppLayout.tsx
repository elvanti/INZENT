import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { AppShell, Button, navItems, useToast } from '@inzent/ui';
import { apiErrorOf, authApi } from '../platform/api';
import { ROLE_LABELS } from '../features/auth';
import { selectActiveMembership, sessionActions } from '../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../state/store';

const ORG_ROLES = new Set(['owner', 'admin', 'team_lead', 'planner', 'assistant']);
const MANAGE_PATHS = ['/manage', '/security', '/coupons', '/billing'];

function navActiveHref(pathname: string): string {
  if (MANAGE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return '/manage';
  return pathname;
}

export function AppLayout() {
  const dispatch = useAppDispatch();
  const me = useAppSelector((s) => s.session.me);
  const active = useAppSelector(selectActiveMembership);
  const { pathname } = useLocation();
  const activeHref = navActiveHref(pathname);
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

  const canSeeOrg = Boolean(active && ORG_ROLES.has(active.role));

  return (
    <AppShell
      items={navItems}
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
          <Button variant="ghost" onClick={() => navigate('/my?tab=consultations')}>
            상담 기록
          </Button>
          <Button variant="ghost" onClick={() => navigate('/my?tab=schedule')}>
            일정
          </Button>
          <Button variant="ghost" onClick={() => navigate('/my?tab=performance')}>
            실적, 유지율
          </Button>
          <Button variant="ghost" onClick={() => navigate('/my?tab=profile')}>
            프로필·명함
          </Button>
          {canSeeOrg ? (
            <Button variant="ghost" onClick={() => navigate('/organization')}>
              조직
            </Button>
          ) : null}
          <hr />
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
