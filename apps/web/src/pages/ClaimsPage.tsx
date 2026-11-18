import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS, CLAIM_TAB_LABELS, CLAIM_TABS, type ClaimTab } from '@bozone/shared';
import { Badge, Button, Notice } from '@bozone/ui';
import { claimsApi } from '../features/claims/api';
import { apiErrorOf } from '../platform/api';
import styles from './Page.module.css';

const PAGE = 20;
export const STATUS_TONE = {
  sent: 'success',
  failed: 'danger',
  partially_failed: 'danger',
  canceled: 'neutral',
  awaiting_signature: 'info',
} as const;

export function ClaimsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClaimTab>('all');
  const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ['claims', tab, page],
    queryFn: () => claimsApi.list({ tab, limit: PAGE, offset: page * PAGE }),
  });
  const total = list.data?.total ?? 0;
  return (
    <>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>청구</h1>
        <Button onClick={() => navigate('/claims/new')}>청구 작성</Button>
      </div>
      <div className={styles.tabs} role="group" aria-label="청구 구분">
        {CLAIM_TABS.map((t) => (
          <Button
            key={t}
            variant={t === tab ? 'primary' : 'secondary'}
            aria-pressed={t === tab}
            onClick={() => (setTab(t), setPage(0))}
          >
            {CLAIM_TAB_LABELS[t]}
          </Button>
        ))}
      </div>
      {list.isError ? (
        <Notice role="alert" tone="danger">
          {apiErrorOf(list.error).message}
        </Notice>
      ) : list.isPending ? (
        <p role="status" className={styles.muted}>
          불러오는 중…
        </p>
      ) : list.data.items.length === 0 ? (
        <Notice>{tab === 'all' ? '아직 작성한 청구가 없습니다.' : `${CLAIM_TAB_LABELS[tab]} 청구가 없습니다.`}</Notice>
      ) : (
        <>
          <ul className={styles.list} aria-label="청구 목록">
            {list.data.items.map((c) => (
              <li key={c.id}>
                <Link to={`/claims/${c.id}`} className={styles.row}>
                  <span className={styles.panelHead}>
                    <strong>
                      {c.claimNo}번 · {c.insuredName}
                    </strong>
                    <Badge tone={STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral'}>
                      {CLAIM_STATUS_LABELS[c.status]}
                    </Badge>
                  </span>
                  <span className={styles.muted}>
                    {CLAIM_LINE_LABELS[c.line]} · 보험사 {c.targetCount}곳 ·{' '}
                    {new Date(c.updatedAt).toLocaleDateString('ko-KR')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {total > PAGE ? (
            <div className={styles.pager}>
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                이전
              </Button>
              <span className={styles.muted}>
                {page + 1} / {Math.ceil(total / PAGE)}
              </span>
              <Button variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>
                다음
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
