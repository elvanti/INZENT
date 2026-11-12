import { Navigate, useLocation, useNavigate } from 'react-router';
import { selectIsAuthenticated, useSessionStore } from '../state/session';
import styles from './Page.module.css';

export function LoginPage() {
  const authed = useSessionStore(selectIsAuthenticated);
  const devLogin = useSessionStore((s) => s.devLogin);
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  if (authed) return <Navigate to={from} replace />;
  return (
    <main className={styles.centered}>
      <h1 className={styles.title}>bozone 로그인</h1>
      <p className={styles.muted}>실제 로그인은 아직 구현되지 않았습니다.</p>
      {import.meta.env.DEV ? (
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            devLogin();
            navigate(from, { replace: true });
          }}
        >
          개발용 가짜 로그인 (DEV ONLY)
        </button>
      ) : (
        <p className={styles.muted}>운영 빌드에서는 로그인할 수 없습니다.</p>
      )}
    </main>
  );
}
