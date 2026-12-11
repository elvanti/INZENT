import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { AuthCard, Button, Notice } from '@inzent/ui';
import { ROLE_LABELS } from './model/roles';
import { useListMyJoinRequestsQuery } from './api';
import page from '@inzent/ui/styles/page.module.css';
import { ApiError, apiErrorOf, authApi, refreshAccessToken } from '../../platform/api';
import { selectSession, sessionActions } from '../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../state/store';

export function SelectTenantPage() {
  const { me, accessToken, status } = useAppSelector(selectSession);
  const dispatch = useAppDispatch();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // 승인은 다른 사람이 하므로 들어올 때마다 다시 묻고, [새로 고침]으로 소속 목록(/me)과 함께 갱신한다
  const joins = useListMyJoinRequestsQuery(undefined, {
    skip: status !== 'authenticated',
    refetchOnMountOrArgChange: true,
  });
  const pending = joins.data?.requests ?? [];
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

  const refresh = async () => {
    if (busy) return;
    setBusy('refresh');
    setError(null);
    try {
      // 신청 목록을 먼저, /me 를 나중에: 그 사이 승인되면 /me 에 조직이 나온다(반대 순서면 두 목록 모두에서 빠진다)
      await joins.refetch();
      let token = accessToken;
      const me = await authApi.me(token).catch(async (e: unknown) => {
        // 이 화면에서 오래 기다려 access 가 만료됐으면 refresh 쿠키로 새로 받아 한 번 더
        if (!(e instanceof ApiError) || e.status !== 401) throw e;
        token = (await refreshAccessToken()) ?? token;
        return authApi.me(token);
      });
      dispatch(sessionActions.setSession({ accessToken: token, me, guard: true })); // 그 사이 로그아웃했으면 버린다
    } catch (e) {
      setError(apiErrorOf(e).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <AuthCard title="조직 선택">
      {me.memberships.length === 0 ? (
        pending.length ? null : (
          <Notice>소속된 조직이 없습니다. 조직 코드로 참여를 신청하거나 초대 메일의 링크로 들어오세요.</Notice>
        )
      ) : (
        <div className={page.form}>
          <p className={page.note}>작업할 조직을 고르세요. 나중에 상단에서 바꿀 수 있습니다.</p>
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
      {pending.length ? (
        <div className={page.group}>
          <span className={page.label}>승인 대기</span>
          {pending.map((r) => (
            <p key={r.tenantId} className={page.note}>
              {r.tenantName}
              {r.teamName ? ` · ${r.teamName}` : ''} — 대표자·팀장의 승인을 기다리고 있습니다.
            </p>
          ))}
        </div>
      ) : null}
      <Link to="/join">조직 코드로 참여 신청</Link>
      <Button variant="ghost" loading={busy === 'refresh'} disabled={busy !== null} onClick={() => void refresh()}>
        승인 여부 새로 고침
      </Button>
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </AuthCard>
  );
}
