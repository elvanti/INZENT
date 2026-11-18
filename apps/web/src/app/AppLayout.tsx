import { matchPath, NavLink, Outlet, useLocation } from 'react-router';
import { AppHeader, Button, type AppHeaderItem } from '@bozone/ui';
import { useSessionStore } from '../state/session';
import styles from './AppLayout.module.css';

const NAV: AppHeaderItem[] = [
  { to: '/', label: '홈', end: true },
  { to: '/customers', label: '고객' },
  { to: '/claims', label: '청구' },
  { to: '/coverage', label: '보장분석' },
];

export function AppLayout() {
  const logout = useSessionStore((s) => s.logout);
  const { pathname } = useLocation();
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
          <Button variant="ghost" onClick={logout}>
            로그아웃
          </Button>
        }
      />
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
