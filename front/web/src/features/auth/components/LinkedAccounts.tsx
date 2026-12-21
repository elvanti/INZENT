import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Badge, Button, Notice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { apiErrorOf, authApi, type OAuthIdentity, type OAuthProvider } from '../../../platform/api';
import { selectSession } from '../../../state/sessionSlice';
import { useAppSelector } from '../../../state/store';
import { goToProvider, savePendingOAuth } from '../browser';
import { PROVIDER_LABELS, PROVIDERS } from '../model/oauth';
import styles from './LinkedAccounts.module.css';

/**
 * 보안 설정의 소셜 로그인 연동: 켜진 업체마다 연동하기·해제. 연동은 업체 화면을 거쳐 /auth/callback 으로 돌아온 뒤
 * 이 화면으로 다시 온다(state.oauthLinked). 비밀번호 로그인은 그대로 남으므로 해제는 바로 한다
 */
export function LinkedAccountsPanel() {
  const { accessToken } = useAppSelector(selectSession);
  const linkedNow = (useLocation().state as { oauthLinked?: OAuthProvider } | null)?.oauthLinked;
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [items, setItems] = useState<OAuthIdentity[] | null>(null);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    const [p, i] = await Promise.all([authApi.oauthProviders(), authApi.oauthIdentities(accessToken)]);
    setProviders(p.providers);
    setItems(i.items);
  }, [accessToken]);
  useEffect(() => {
    load().catch((e: unknown) => setError(apiErrorOf(e).message));
  }, [load]);

  if (!accessToken || !items) return null;
  // 서버에서 꺼진 업체라도 이미 붙어 있으면 해제할 수 있게 보인다
  const shown = PROVIDERS.filter((p) => providers.includes(p) || items.some((i) => i.provider === p));
  if (!shown.length) return null;

  const run = async (p: OAuthProvider, fn: () => Promise<void>) => {
    setBusy(p);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(apiErrorOf(e).message);
    } finally {
      setBusy(null);
    }
  };
  const link = (p: OAuthProvider) =>
    run(p, async () => {
      const { url } = await authApi.oauthLinkStart(accessToken, p);
      savePendingOAuth({ provider: p, intent: 'link' });
      goToProvider(url);
    });
  const unlink = (p: OAuthProvider) =>
    run(p, async () => {
      await authApi.oauthUnlink(accessToken, p);
      await load();
    });

  return (
    <Panel title="소셜 로그인 연동">
      <p className={page.muted}>
        연동하면 그 계정으로도 로그인할 수 있습니다. 2단계 인증을 켰다면 소셜 로그인 때도 인증 코드를 묻습니다.
      </p>
      {linkedNow && items.some((i) => i.provider === linkedNow) ? (
        <Notice tone="success">{PROVIDER_LABELS[linkedNow]} 계정을 연동했습니다.</Notice>
      ) : null}
      <ul className={styles.list}>
        {shown.map((p) => {
          const it = items.find((i) => i.provider === p);
          return (
            <li key={p} className={styles.row}>
              <span className={styles.name}>{PROVIDER_LABELS[p]}</span>
              <span className={styles.status}>
                {it ? <Badge tone="success">연동됨</Badge> : <Badge>연동 안 됨</Badge>}
                {it?.email ? <span className={page.muted}>{it.email}</span> : null}
              </span>
              {it ? (
                <Button
                  variant="ghost"
                  loading={busy === p}
                  disabled={busy !== null}
                  aria-label={`${PROVIDER_LABELS[p]} 연동 해제`}
                  onClick={() => void unlink(p)}
                >
                  해제
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  loading={busy === p}
                  disabled={busy !== null || !providers.includes(p)}
                  aria-label={`${PROVIDER_LABELS[p]} 연동하기`}
                  onClick={() => void link(p)}
                >
                  연동하기
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
