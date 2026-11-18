import { useState } from 'react';
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { AppHeader, Button, useToast, type AppHeaderItem } from '@bozone/ui';
import { apiErrorOf, authApi } from '../platform/api';
import { selectActiveMembership, useSessionStore } from '../state/session';
import { ROLE_LABELS } from '../pages/SelectTenantPage';
import styles from './AppLayout.module.css';

const NAV: AppHeaderItem[] = [
  { to: '/', label: '홈', end: true },
  { to: '/customers', label: '고객' },
  { to: '/claims', label: '청구' },
  { to: '/coverage', label: '보장분석' },
];

export function AppLayout() {
  const clear = useSessionStore((s) => s.clear);
  const me = useSessionStore((s) => s.me);
  const active = useSessionStore(selectActiveMembership);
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
      clear('logout');
      navigate('/login', { replace: true });
      setBusy(false);
    }
  };

  return (
    <div className={styles.shell}>
      <AppHeader
        brand="bozone"
        items={NAV}
        isActive={(i) => matchPath({ path: i.to, end: i.end ?? false }, pathname) !== null}
        renderLink={(i, { children, ...p }) => (
          <NavLink to={i.to} end={i.end} {...p}>
            {children}
          </NavLink>
        )}
        actions={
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
      />
      {active ? (
        <p className={styles.context}>
          {active.tenantName} · {ROLE_LABELS[active.role]}
        </p>
      ) : null}
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
