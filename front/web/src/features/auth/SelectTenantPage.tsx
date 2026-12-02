import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { AuthCard, Button, Notice } from '@bozone/ui';
import { ROLE_LABELS } from './model/roles';
import page from '@bozone/ui/styles/page.module.css';
import styles from './components/auth.module.css';
import { apiErrorOf, authApi } from '../../platform/api';
import { selectSession, sessionActions } from '../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../state/store';

export function SelectTenantPage() {
  const { me, accessToken, status } = useAppSelector(selectSession);
  const dispatch = useAppDispatch();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (status !== 'authenticated' || !me || !accessToken) return <Navigate to="/login" replace />;

  const choose = async (tenantId: string) => {
    // 전환 중에는 다른 조직을 고르지 못한다(늦게 끝난 앞 전환이 마지막 선택을 덮지 않게)
    if (busy) return;
    setBusy(tenantId);
    setError(null);
    try {
      const t = (await authApi.switchTenant(accessToken, tenantId)).accessToken;
      dispatch(sessionActions.setSession({ accessToken: t, me: await authApi.me(t) }));
      navigate(from, { replace: true });
    } catch (e) {
      setError(apiErrorOf(e).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <AuthCard title="조직 선택">
      {me.memberships.length === 0 ? (
        <Notice>소속된 조직이 없습니다. 초대 메일의 링크로 들어오거나 관리자에게 문의하세요.</Notice>
      ) : (
        <div className={page.form}>
          <p className={styles.muted}>작업할 조직을 고르세요. 나중에 상단에서 바꿀 수 있습니다.</p>
          {me.memberships.map((m) => (
            <Button
              key={m.tenantId}
              variant={m.tenantId === me.activeTenantId ? 'primary' : 'secondary'}
              block
              size="lg"
              loading={busy === m.tenantId}
              disabled={busy !== null && busy !== m.tenantId}
              onClick={() => void choose(m.tenantId)}
            >
              {m.tenantName} · {ROLE_LABELS[m.role]}
            </Button>
          ))}
        </div>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </AuthCard>
  );
}
