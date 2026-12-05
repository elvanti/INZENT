import { Link, useParams, useSearchParams } from 'react-router';
import { Notice, Select, BrandMark } from '@inzent/ui';
import { errorOf } from '../../platform/api/errors';
import { useGetLegalDocumentQuery, useListLegalDocumentsQuery } from './api';
import { fmtDate } from './model';
import { LegalDocumentBody, SecurityLimitsNotice } from './components/LegalDocumentBody';
import styles from './components/legal.module.css';

const TYPES = ['planner_terms', 'privacy_policy', 'processing_entrustment'] as const;

/**
 * 공개 약관 화면(로그인 불필요): /legal/:type. 시행 중 본문과 지난 버전(?v=<id>) 열람.
 * 대외 표기 필수 안내(키 분실 시 복구 불가·웹 코드 공급망 한계)를 본문 위에 늘 보인다.
 */
export function LegalPage() {
  const { type = 'planner_terms' } = useParams();
  const [params, setParams] = useSearchParams();
  const list = useListLegalDocumentsQuery();
  const versionId = params.get('v');
  const old = useGetLegalDocumentQuery({ id: versionId ?? '' }, { skip: !versionId });
  const current = list.data?.items.find((d) => d.consentType === type);
  const versions = list.data?.versions.filter((v) => v.consentType === type) ?? [];
  // 고른 버전이 이 종류의 문서일 때만 보여 준다(다른 종류 문서 id 를 주소에 넣어도 이 탭에 섞이지 않게)
  const shown = versionId ? (old.data?.consentType === type ? old.data : undefined) : current;
  const error = list.error ?? (versionId ? old.error : undefined);

  return (
    <main className={styles.page}>
      <p className={styles.brand}>
        <BrandMark />
        INZENT
      </p>
      <h1 className={styles.title}>약관·정책</h1>
      <nav aria-label="문서 종류">
        <ul className={styles.tabs}>
          {TYPES.map((t) => {
            const title = list.data?.items.find((d) => d.consentType === t)?.title ?? t;
            return (
              <li key={t}>
                <Link className={styles.tab} to={`/legal/${t}`} aria-current={t === type ? 'page' : undefined}>
                  {title}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <SecurityLimitsNotice />
      {error ? (
        <Notice role="alert" tone="danger">
          {errorOf(error).message}
        </Notice>
      ) : list.isLoading || (versionId && old.isFetching) ? (
        <p role="status">불러오는 중…</p>
      ) : !shown ? (
        <Notice>아직 게시된 문서가 없습니다.</Notice>
      ) : (
        <article aria-labelledby="legal-doc-title">
          <h2 id="legal-doc-title" className={styles.title}>
            {shown.title}
          </h2>
          <p className={styles.meta}>
            {shown.version} · {fmtDate(shown.effectiveAt)} 시행{shown.id !== current?.id ? ' · 지난 버전' : ''}
          </p>
          {versions.length > 1 ? (
            <Select
              label="버전"
              value={versionId ?? current?.id ?? ''}
              onValueChange={(v) => setParams(v === current?.id ? {} : { v })}
              options={versions.map((v) => ({
                value: v.id,
                label: `${v.version} (${fmtDate(v.effectiveAt)} 시행${v.id === current?.id ? ', 현재' : ''})`,
              }))}
            />
          ) : null}
          <LegalDocumentBody body={shown.body} headingLevel={3} />
        </article>
      )}
      <div className={styles.links}>
        <Link to="/login">로그인</Link>
        <Link to="/signup">회원가입</Link>
      </div>
    </main>
  );
}
