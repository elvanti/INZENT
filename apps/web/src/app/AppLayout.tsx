import { NavLink, Outlet } from 'react-router';
import { useSessionStore } from '../state/session';
import styles from './AppLayout.module.css';

export function AppLayout() {
  const logout = useSessionStore((s) => s.logout);
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>bozone</span>
        <nav className={styles.nav} aria-label="주 메뉴">
          <NavLink to="/" end>
            홈
          </NavLink>
          <NavLink to="/customers">고객</NavLink>
          <NavLink to="/claims">청구</NavLink>
          <NavLink to="/coverage">보장분석</NavLink>
        </nav>
        <button type="button" className={styles.logout} onClick={logout}>
          로그아웃
        </button>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
