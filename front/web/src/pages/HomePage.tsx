import { Link } from 'react-router';
import { CLAIM_STATUS_LABELS, type ClaimStatus } from '@bozone/shared';
import { EmptyState, Notice, PageHeader, StatusBadge } from '@bozone/ui';
import { useListClaimsPageQuery } from '../features/claims';
import { useListCustomersQuery } from '../features/customers';
import { useAppSelector } from '../state/store';
import styles from './Page.module.css';

const IN_PROGRESS: readonly ClaimStatus[] = ['draft', 'awaiting_signature', 'signed', 'document_ready'];

export function HomePage() {
  const sec = useAppSelector((s) => s.session.me?.security);
  const needsSetup = sec && (!sec.totpEnabled || !sec.sessionDeviceId);
  const customers = useListCustomersQuery({ sort: 'recent', limit: 5, offset: 0 });
  // 진행 중 = 작성 중 탭(draft·signed·document_ready) + 비대면 대기 탭(awaiting_signature). API에 상태 목록 필터가 없어 두 탭을 합친다.
  const drafting = useListClaimsPageQuery({ tab: 'drafting', limit: 50, offset: 0 });
  const untact = useListClaimsPageQuery({ tab: 'untact', limit: 50, offset: 0 });
  const claims = {
    isLoading: drafting.isLoading || untact.isLoading,
    // 둘 중 하나라도 처음 받기에 실패했으면 빈 목록이 아니라 오류로 보여 준다
    isError: (drafting.isError && !drafting.data) || (untact.isError && !untact.data),
    data: drafting.data ?? untact.data,
  };
  const customerItems = customers.data?.items ?? [];
  const claimItems = [...(drafting.data?.items ?? []), ...(untact.data?.items ?? [])]
    .filter((c) => IN_PROGRESS.includes(c.status as ClaimStatus))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const counts = IN_PROGRESS.map((st) => [st, claimItems.filter((c) => c.status === st).length] as const).filter(
    ([, n]) => n > 0,
  );
  return (
    <>
      <PageHeader title="홈" />
      {needsSetup ? (
        <Notice tone="warning">
          고객 민감 정보를 다루려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다.{' '}
          <Link to="/security">보안 설정으로 가기</Link>
        </Notice>
      ) : null}
      <div className={styles.cards}>
        <section aria-labelledby="home-customers">
          <h2 id="home-customers">최근 고객</h2>
          {customers.isLoading ? (
            <p role="status">불러오는 중…</p>
          ) : customers.isError && !customers.data ? (
            <Notice role="alert" tone="danger">
              최근 고객을 불러오지 못했습니다.
            </Notice>
          ) : customerItems.length === 0 ? (
            <EmptyState title="아직 등록한 고객이 없습니다" action={<Link to="/customers/new">고객 등록</Link>} />
          ) : (
            <ul>
              {customerItems.slice(0, 5).map((c) => (
                <li key={c.id}>
                  <Link to={`/customers/${c.id}`}>{c.name}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="home-claims">
          <h2 id="home-claims">진행 중 청구</h2>
          {counts.length > 0 ? (
            <p>
              {counts.map(([st, n]) => (
                <StatusBadge key={st} tone={st === 'awaiting_signature' ? 'info' : 'neutral'}>
                  {CLAIM_STATUS_LABELS[st]} {n}
                </StatusBadge>
              ))}
            </p>
          ) : null}
          {claims.isLoading ? (
            <p role="status">불러오는 중…</p>
          ) : claims.isError ? (
            <Notice role="alert" tone="danger">
              최근 청구를 불러오지 못했습니다.
            </Notice>
          ) : claimItems.length === 0 ? (
            <EmptyState title="진행 중인 청구가 없습니다" action={<Link to="/claims/new">청구 작성</Link>} />
          ) : (
            <ul>
              {claimItems.slice(0, 5).map((c) => (
                <li key={c.id}>
                  <Link to={`/claims/${c.id}`}>
                    {c.claimNo}번 · {c.insuredName} ({CLAIM_STATUS_LABELS[c.status]})
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
