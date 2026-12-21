import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { AuthCard, Notice } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useFinishLogin } from './components/useFinishLogin';
import { clearPendingOAuth, readPendingOAuth, rememberLoginMethod } from './browser';
import { isProvider, PROVIDER_LABELS, readCallback } from './model/oauth';
import { ApiError, apiErrorOf, authApi } from '../../platform/api';
import { useAppSelector } from '../../state/store';

/** 가입으로 넘길 때 가입 화면이 받는 값(SignupPage) */
export interface OAuthSignupState {
  provider: import('../../platform/api').OAuthProvider;
  token: string;
  email: string | null;
  name: string | null;
}

/**
 * 업체 로그인 화면에서 돌아오는 곳(/auth/callback/<업체>?code&state). 떠나기 전에 남긴 이어 가기 정보(로그인·연동)를 읽어
 * 서버에 code·state 를 넘긴다. 연동은 로그인한 세션이 필요하므로 앱 시작의 세션 복원이 끝난 뒤에 한다.
 */
export function OAuthCallbackPage() {
  const { provider } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const finish = useFinishLogin();
  const status = useAppSelector((s) => s.session.status);
  const token = useAppSelector((s) => s.session.accessToken);
  const [error, setError] = useState<{ text: string; to: string; back: string } | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (status === 'unknown' || started.current) return;
    // code 는 한 번만 쓸 수 있다(StrictMode 의 effect 두 번 실행에도 한 번만)
    started.current = true;
    const pending = readPendingOAuth();
    clearPendingOAuth();
    const q = readCallback(location.search);
    const link = pending?.intent === 'link';
    const fail = (text: string) =>
      setError(link ? { text, to: '/security', back: '보안 설정으로' } : { text, to: '/login', back: '로그인으로' });
    if (!isProvider(provider) || !pending || pending.provider !== provider || q.kind === 'invalid')
      return fail('소셜 로그인 요청을 확인하지 못했습니다. 처음부터 다시 해 주세요.');
    const label = PROVIDER_LABELS[provider];
    if (q.kind === 'denied') return fail(`${label} 로그인을 취소했습니다.`);
    const body = { code: q.code, state: q.state };

    void (async () => {
      try {
        if (link) {
          if (!token) return fail('로그인이 풀렸습니다. 다시 로그인한 뒤 연동해 주세요.');
          await authApi.oauthLink(token, provider, body);
          navigate('/security', { replace: true, state: { oauthLinked: provider } });
          return;
        }
        const r = await authApi.oauthLogin(provider, body);
        if ('accessToken' in r) {
          rememberLoginMethod(provider);
          await finish(r.accessToken, { from: pending.from });
        } else if ('mfaRequired' in r) {
          // 2단계 인증은 로그인 화면의 그 단계에서 마친다
          navigate('/login', { replace: true, state: { mfaToken: r.mfaToken, via: provider, from: pending.from } });
        } else if (r.emailTaken) {
          fail(
            `${r.email ?? '이 이메일'}로 이미 가입한 계정이 있습니다. 이메일로 로그인한 뒤 보안 설정에서 ${label} 계정을 연동해 주세요.`,
          );
        } else {
          const oauth: OAuthSignupState = { provider, token: r.signupToken, email: r.email, name: r.name };
          navigate(pending.signupPath ?? '/signup', { replace: true, state: { oauth, from: pending.from } });
        }
      } catch (e) {
        // 업체 장애(502)는 서버가 내부 오류로 가린다
        fail(
          e instanceof ApiError && e.status === 502
            ? `${label}에서 계정 정보를 받지 못했습니다. 다시 시도해 주세요.`
            : apiErrorOf(e).message,
        );
      }
    })();
  }, [status, provider, location.search, token, navigate, finish]);

  return (
    <AuthCard title="소셜 로그인">
      {error ? (
        <div className={page.form}>
          <Notice role="alert" tone="danger">
            {error.text}
          </Notice>
          <Link to={error.to}>{error.back}</Link>
        </div>
      ) : (
        <p role="status" aria-live="polite" className={page.note}>
          계정을 확인하는 중…
        </p>
      )}
    </AuthCard>
  );
}
