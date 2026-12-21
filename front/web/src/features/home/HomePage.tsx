import { Link, useNavigate } from 'react-router';
import { CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS } from '@inzent/shared';
import {
  Avatar,
  Badge,
  Button,
  ChevronRightIcon,
  DotIcon,
  EmptyState,
  Notice,
  PageHeader,
  Panel,
  PlusIcon,
} from '@inzent/ui';
import pageStyles from '@inzent/ui/styles/page.module.css';
import { STATUS_TONE, useListClaimsPageQuery, type ClaimSummary } from '../claims';
import { useListCustomersQuery } from '../customers';
import { useAppSelector } from '../../state/store';
import styles from './components/home.module.css';

const pad = (n: number) => String(n).padStart(2, '0');
const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
};
const toneOf = (c: ClaimSummary) => STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral';
const TODO_TEXT: Partial<Record<ClaimSummary['status'], (name: string) => string>> = {
  failed: (n) => `${n} 고객님 청구 전송에 실패했어요.`,
  partially_failed: (n) => `${n} 고객님 청구 일부가 전송에 실패했어요.`,
  awaiting_signature: (n) => `${n} 고객님의 서명을 기다리고 있어요.`,
};

export function HomePage() {
  const navigate = useNavigate();
  const me = useAppSelector((s) => s.session.me);
  const sec = me?.security;
  const userName = me?.user.name.trim();
  const needsSetup = sec && (!sec.totpEnabled || !sec.sessionDeviceId);
  const customers = useListCustomersQuery({ sort: 'recent', limit: 5, offset: 0 });
  const recent = useListClaimsPageQuery({ tab: 'all', limit: 5, offset: 0 });
  // 건수는 탭별 total 로 센다(목록은 앞 몇 건만 받는다)
  const drafting = useListClaimsPageQuery({ tab: 'drafting', limit: 1, offset: 0 });
  const untact = useListClaimsPageQuery({ tab: 'untact', limit: 5, offset: 0 });
  const failed = useListClaimsPageQuery({ tab: 'failed', limit: 5, offset: 0 });
  const completed = useListClaimsPageQuery({ tab: 'completed', limit: 1, offset: 0 });

  const stats = [
    { label: '작성 중', tone: 'info', q: drafting },
    { label: '서명 대기', tone: 'warning', q: untact },
    { label: '전송 실패', tone: 'danger', q: failed },
    { label: '전송 완료', tone: 'success', q: completed },
  ] as const;
  const todos = [...(failed.data?.items ?? []), ...(untact.data?.items ?? [])].slice(0, 5);
  const customerItems = customers.data?.items ?? [];

  return (
    <>
      {/* 휴대폰에서는 제목·건수 띠가 잉크 바탕 머리 띠가 된다 */}
      <div className={styles.hero}>
        <PageHeader
          title={userName ? `안녕하세요! ${userName}님` : '안녕하세요!'}
          actions={
            <Button icon={<PlusIcon />} onClick={() => navigate('/claims/new')}>
              새 청구서
            </Button>
          }
        />
        <section aria-label="청구 현황" className={styles.stats}>
          {stats.map((s) => (
            <div key={s.label} className={styles.stat}>
              <span className={styles.statLabel}>
                <span aria-hidden="true" className={styles.dot} data-tone={s.tone} />
                {s.label}
              </span>
              {s.q.data ? (
                <span className={styles.statValue}>
                  <strong data-tone={s.tone === 'danger' && s.q.data.total > 0 ? 'danger' : undefined}>
                    {s.q.data.total}
                  </strong>
                  <span className={styles.statUnit}>건</span>
                </span>
              ) : (
                <strong className={styles.statValue}>–</strong>
              )}
            </div>
          ))}
        </section>
      </div>
      {needsSetup ? (
        <div className={styles.notice}>
          <Notice tone="warning">
            고객 민감 정보를 다루려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다.{' '}
            <Link to="/security">보안 설정으로 가기</Link>
          </Notice>
        </div>
      ) : null}

      <div className={styles.columns}>
        <Panel
          title="최근 청구"
          className={styles.main}
          actions={
            <Link to="/claims" className={styles.more}>
              전체 보기
              <ChevronRightIcon aria-hidden="true" />
            </Link>
          }
        >
          {recent.isLoading ? (
            <p role="status">불러오는 중…</p>
          ) : recent.isError && !recent.data ? (
            <Notice role="alert" tone="danger">
              최근 청구를 불러오지 못했습니다.
            </Notice>
          ) : !recent.data?.items.length ? (
            <EmptyState title="아직 작성한 청구가 없습니다" action={<Link to="/claims/new">청구 작성</Link>} />
          ) : (
            <div className={pageStyles.tableWrap}>
              <table className={pageStyles.table}>
                <thead>
                  <tr>
                    <th scope="col">번호</th>
                    <th scope="col">피보험자</th>
                    <th scope="col">구분</th>
                    <th scope="col">상태</th>
                    <th scope="col" className={styles.right}>
                      수정
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recent.data.items.map((c) => (
                    <tr key={c.id}>
                      <td className={styles.num}>#{c.claimNo}</td>
                      <td>
                        <Link to={`/claims/${c.id}`} className={styles.rowLink}>
                          {c.insuredName}
                        </Link>
                      </td>
                      <td>{CLAIM_LINE_LABELS[c.line]}</td>
                      <td>
                        <Badge size="md" tone={toneOf(c)} icon={<DotIcon />}>
                          {CLAIM_STATUS_LABELS[c.status]}
                        </Badge>
                      </td>
                      <td className={`${styles.num} ${styles.right}`}>{shortDate(c.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className={styles.side}>
          <section aria-labelledby="home-todo" className={styles.todo}>
            <h2 id="home-todo" className={styles.todoTitle}>
              지금 할 일
            </h2>
            {failed.isLoading || untact.isLoading ? (
              <p role="status">불러오는 중…</p>
            ) : todos.length === 0 ? (
              <p className={styles.todoEmpty}>지금 처리할 청구가 없습니다.</p>
            ) : (
              <ul className={styles.todoList}>
                {todos.map((c) => (
                  <li key={c.id}>
                    <Link to={`/claims/${c.id}`} className={styles.todoItem}>
                      <DotIcon className={styles.todoDot} data-tone={toneOf(c)} />
                      {TODO_TEXT[c.status]?.(c.insuredName) ?? `${c.insuredName} 고객님 청구`}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <Panel title="최근 고객">
            {customers.isLoading ? (
              <p role="status">불러오는 중…</p>
            ) : customers.isError && !customers.data ? (
              <Notice role="alert" tone="danger">
                최근 고객을 불러오지 못했습니다.
              </Notice>
            ) : customerItems.length === 0 ? (
              <EmptyState title="아직 등록한 고객이 없습니다" action={<Link to="/customers/new">고객 등록</Link>} />
            ) : (
              <ul className={styles.customers}>
                {customerItems.map((c) => (
                  <li key={c.id}>
                    <Link to={`/customers/${c.id}`} className={styles.customer}>
                      <Avatar name={c.name} />
                      <span className={styles.customerName}>{c.name}</span>
                      <ChevronRightIcon aria-hidden="true" className={styles.chevron} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
