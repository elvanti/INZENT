import { useEffect, useState } from 'react';
import { Badge, Notice } from '@yuzu/ui';
import focus from '@yuzu/ui/styles/focus.module.css';
import { apiErrorOf, authApi, type OAuthProvider } from '../../../platform/api';
import { goToProvider, lastLoginMethod, savePendingOAuth } from '../browser';
import { PROVIDER_LABELS, PROVIDERS } from '../model/oauth';
import { SocialLogo } from './SocialLogos';
import styles from './SocialLogin.module.css';

/** 최근 사용 표시(이 브라우저에서 마지막으로 로그인한 방법) */
export const RecentBadge = () => (
  <Badge tone="info" className={styles.recent}>
    최근 사용
  </Badge>
);

/**
 * 소셜 로그인 버튼(켜진 업체만, 시안 A01 순서·업체 색). 연동된 계정이면 바로 로그인, 없으면 가입 화면을 채워 준다.
 * 업체 화면으로 떠났다 /auth/callback/<업체> 로 돌아온다(OAuthCallbackPage). Apple 은 API 중계를 거쳐 같은 곳으로 온다.
 */
export function SocialLogin({
  from,
  signupPath,
  verb = '로그인',
  showRecent = true,
}: {
  from?: string;
  signupPath?: string;
  verb?: string;
  /** 가입 화면에서는 '최근 사용'을 붙이지 않는다(새 계정을 만드는 중이라 어색하다) */
  showRecent?: boolean;
}) {
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = showRecent ? lastLoginMethod() : null;
  useEffect(() => {
    let live = true;
    // 못 받으면 버튼만 빠진다(이메일 로그인은 그대로)
    authApi
      .oauthProviders()
      .then((r) => live && setProviders(PROVIDERS.filter((p) => r.providers.includes(p))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!providers.length) return null;

  const go = async (p: OAuthProvider) => {
    setBusy(p);
    setError(null);
    try {
      const { url } = await authApi.oauthStart(p);
      savePendingOAuth({ provider: p, intent: 'login', from, signupPath });
      goToProvider(url);
    } catch (e) {
      setError(apiErrorOf(e).message);
      setBusy(null);
    }
  };

  return (
    <div className={styles.root}>
      <p className={styles.divider}>
        <span>또는 간편 {verb}</span>
      </p>
      {providers.map((p) => (
        <button
          key={p}
          type="button"
          className={[styles.button, focus.ring].join(' ')}
          data-provider={p}
          disabled={busy !== null}
          aria-busy={busy === p || undefined}
          onClick={() => void go(p)}
        >
          <SocialLogo provider={p} />
          {PROVIDER_LABELS[p]}로 {verb}
          {last === p ? <RecentBadge /> : null}
        </button>
      ))}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </div>
  );
}
