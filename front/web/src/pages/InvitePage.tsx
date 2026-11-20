import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { Notice } from '@bozone/ui';
import { AuthCard } from '../features/auth/AuthCard';
import { fragmentToken } from '../features/auth/flow';
import { useFinishLogin } from '../features/auth/useFinishLogin';
import { apiErrorOf, authApi } from '../platform/api';
import { useSessionStore } from '../state/session';

/** 초대 링크(/invite#token=…). 로그인(또는 가입) 뒤 이 화면으로 돌아와 수락하고 그 조직으로 전환한다 */
export function InvitePage() {
  const { hash, pathname } = useLocation();
  const token = useMemo(() => fragmentToken(hash), [hash]);
  const status = useSessionStore((s) => s.status);
  const access = useSessionStore((s) => s.accessToken);
  const finish = useFinishLogin();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (status !== 'authenticated' || !token || !access || started.current) return;
    started.current = true;
    authApi
      .acceptInvitation(access, token)
      .then((r) => finish(access, { preferredTenantId: r.tenantId }))
      .catch((e: unknown) => setError(apiErrorOf(e).message));
  }, [status, token, access, finish]);

  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: `${pathname}${hash}` }} />;
  return (
    <AuthCard title="조직 초대" footer={<Link to="/">홈으로</Link>}>
      {!token ? (
        <Notice role="alert" tone="danger">
          초대 링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요.
        </Notice>
      ) : error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : (
        <Notice role="status">초대를 수락하는 중입니다…</Notice>
      )}
    </AuthCard>
  );
}
