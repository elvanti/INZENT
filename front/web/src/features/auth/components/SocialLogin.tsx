import { useEffect, useState } from 'react';
import { Badge, Button, Notice } from '@inzent/ui';
import { apiErrorOf, authApi, type OAuthProvider } from '../../../platform/api';
import { goToProvider, lastLoginMethod, savePendingOAuth } from '../browser';
import { PROVIDER_LABELS } from '../model/oauth';
import styles from './SocialLogin.module.css';

/** 최근 사용 표시(이 브라우저에서 마지막으로 로그인한 방법) */
export const RecentBadge = () => (
  <Badge tone="info" className={styles.recent}>
    최근 사용
  </Badge>
);

/**
 * 소셜 로그인 버튼(켜진 업체만). 연동된 계정이면 바로 로그인, 없으면 가입 화면을 채워 준다.
 * 업체 화면으로 떠났다 /auth/callback/<업체> 로 돌아온다(OAuthCallbackPage).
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
      .then((r) => live && setProviders(r.providers))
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
        <span>또는</span>
      </p>
      {providers.map((p) => (
        <Button
          key={p}
          variant="secondary"
          size="lg"
          block
          loading={busy === p}
          disabled={busy !== null}
          onClick={() => void go(p)}
        >
          {PROVIDER_LABELS[p]}로 {verb}
          {last === p ? <RecentBadge /> : null}
        </Button>
      ))}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </div>
  );
}
