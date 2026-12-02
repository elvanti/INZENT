import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS, CLAIM_TAB_LABELS, CLAIM_TABS, type ClaimTab } from '@bozone/shared';
import { Badge, Button, Notice, PageHeader } from '@bozone/ui';
import pageStyles from '@bozone/ui/styles/page.module.css';
import { useListClaimsPageQuery } from './api';
import { errorOf } from '../../platform/api/errors';
import { STATUS_TONE } from './model/statusTone';
import styles from './components/claims.module.css';

const PAGE = 20;
/** 청구 목록(탭·페이지) */
export function ClaimsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClaimTab>('all');
  const [page, setPage] = useState(0);
  const list = useListClaimsPageQuery({ tab, limit: PAGE, offset: page * PAGE });
  const total = list.currentData?.total ?? 0;
  return (
    <>
      <PageHeader title="청구" actions={<Button onClick={() => navigate('/claims/new')}>청구 작성</Button>} />
      <div className={pageStyles.tabs} role="group" aria-label="청구 구분">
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
          {errorOf(list.error).message}
        </Notice>
      ) : !list.currentData ? (
        <p role="status" className={pageStyles.muted}>
          불러오는 중…
        </p>
      ) : list.currentData.items.length === 0 ? (
        <Notice>{tab === 'all' ? '아직 작성한 청구가 없습니다.' : `${CLAIM_TAB_LABELS[tab]} 청구가 없습니다.`}</Notice>
      ) : (
        <>
          <ul className={pageStyles.list} aria-label="청구 목록">
            {list.currentData.items.map((c) => (
              <li key={c.id}>
                <Link to={`/claims/${c.id}`} className={pageStyles.row}>
                  <span className={styles.panelHead}>
                    <strong>
                      {c.claimNo}번 · {c.insuredName}
                    </strong>
                    <Badge tone={STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral'}>
                      {CLAIM_STATUS_LABELS[c.status]}
                    </Badge>
                  </span>
                  <span className={pageStyles.muted}>
                    {CLAIM_LINE_LABELS[c.line]} · 보험사 {c.targetCount}곳 ·{' '}
                    {new Date(c.updatedAt).toLocaleDateString('ko-KR')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {total > PAGE ? (
            <div className={pageStyles.pager}>
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                이전
              </Button>
              <span className={pageStyles.muted}>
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
