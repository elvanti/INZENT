import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Checkbox, Notice, BrandMark } from '@inzent/ui';
import { apiErrorOf, authApi } from '../../../platform/api';
import { errorOf } from '../../../platform/api/errors';
import { selectAccessToken, sessionActions } from '../../../state/sessionSlice';
import { store, useAppDispatch } from '../../../state/store';
import { useAcceptLegalDocumentsMutation, useListLegalDocumentsQuery } from '../api';
import { fmtDate } from '../model';
import { LegalDocumentBody, SecurityLimitsNotice } from './LegalDocumentBody';
import styles from './legal.module.css';

/**
 * 약관 동의 화면(FN-070): 로그인했지만 시행 중 문서에 동의(재동의)가 필요하면(me.legalPending) 앱 대신 보인다.
 * 시행 중 문서 전부를 본문과 함께 보여 주고, 모두 체크해야 동의할 수 있다. 동의 후 내 정보를 다시 받아 게이트를 푼다.
 */
export function LegalConsentGate() {
  const dispatch = useAppDispatch();
  const docs = useListLegalDocumentsQuery();
  const [accept, { isLoading }] = useAcceptLegalDocumentsMutation();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const items = docs.data?.items ?? [];
  const all = items.length > 0 && items.every((d) => checked[d.id]);

  const submit = async () => {
    setError(null);
    try {
      await accept({ body: { consentDocumentIds: items.map((d) => d.id) } }).unwrap();
      // 동의 요청 중 401 → refresh로 토큰이 바뀌었을 수 있어 store에서 최신 토큰을 읽는다(StepUp과 같은 방식)
      const token = selectAccessToken(store.getState());
      if (token) dispatch(sessionActions.setSession({ accessToken: token, me: await authApi.me(token), guard: true }));
    } catch (e) {
      // RTK Query 오류(동의 요청) 또는 ApiError(내 정보 다시 받기)
      const v = e instanceof Error ? apiErrorOf(e) : errorOf(e);
      setError(v.message);
      if (v.code === 'not_current') void docs.refetch();
    }
  };
  const logout = async () => {
    await authApi.logout().catch(() => undefined);
    dispatch(sessionActions.clear('logout'));
  };

  return (
    <main className={styles.page}>
      <p className={styles.brand}>
        <BrandMark />
        INZENT
      </p>
      <h1 className={styles.title}>약관 동의</h1>
      <p className={styles.meta}>
        서비스를 쓰려면 아래 문서를 읽고 동의해 주세요. 개정된 문서는 다시 동의가 필요할 수 있습니다.
      </p>
      <SecurityLimitsNotice />
      {docs.error ? (
        <Notice role="alert" tone="danger">
          {errorOf(docs.error).message}
        </Notice>
      ) : docs.isLoading ? (
        <p role="status">불러오는 중…</p>
      ) : (
        items.map((d) => (
          <section key={d.id} className={styles.item} aria-labelledby={`legal-${d.id}`}>
            <h2 id={`legal-${d.id}`} className={styles.title}>
              {d.title}
            </h2>
            <p className={styles.meta}>
              {d.version} · {fmtDate(d.effectiveAt)} 시행 · <Link to={`/legal/${d.consentType}`}>새 화면으로 보기</Link>
            </p>
            <div className={styles.scroll} tabIndex={0} aria-label={`${d.title} 본문`}>
              <LegalDocumentBody body={d.body} headingLevel={3} />
            </div>
            <Checkbox
              checked={Boolean(checked[d.id])}
              onCheckedChange={(v) => setChecked((c) => ({ ...c, [d.id]: v }))}
              label={`${d.title}에 동의합니다(필수)`}
            />
          </section>
        ))
      )}
      {items.length > 1 ? (
        <Checkbox
          checked={all ? true : items.some((d) => checked[d.id]) ? 'indeterminate' : false}
          onCheckedChange={(v) => setChecked(Object.fromEntries(items.map((d) => [d.id, v])))}
          label="모두 동의합니다"
        />
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <div className={styles.actions}>
        <Button disabled={!all} loading={isLoading} onClick={() => void submit()}>
          동의하고 시작하기
        </Button>
        <Button variant="ghost" onClick={() => void logout()}>
          로그아웃
        </Button>
      </div>
    </main>
  );
}
