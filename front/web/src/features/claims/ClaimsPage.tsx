import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_BULK_SKIP_LABELS,
  CLAIM_LINE_LABELS,
  CLAIM_STATUS_LABELS,
  CLAIM_TAB_LABELS,
  CLAIM_TABS,
  claimRowsToCsv,
  type ClaimTab,
} from '@inzent/shared';
import { Badge, Button, Notice, PageHeader, Panel } from '@inzent/ui';
import pageStyles from '@inzent/ui/styles/page.module.css';
import { useCheckClaimsBulkSendMutation, useLazyExportClaimsQuery, useListClaimsPageQuery } from './api';
import { downloadText } from './browser';
import styles from './components/claims.module.css';
import { errorOf } from '../../platform/api/errors';
import { STATUS_TONE } from './model/statusTone';
import type { CheckClaimsBulkSendApiResponse } from '../../platform/api/generated';

const PAGE = 20;
type Plan = CheckClaimsBulkSendApiResponse;

function PlanList({ label, items }: { label: string; items: Plan['send'] }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3 className={pageStyles.subtitle}>{label}</h3>
      <ul className={pageStyles.bullets} aria-label={label}>
        {items.map((c) => (
          <li key={c.id}>
            <Link to={`/claims/${c.id}`}>
              {c.claimNo}번 · {c.insuredName}
            </Link>{' '}
            (보험사 {c.targetCount}곳)
          </li>
        ))}
      </ul>
    </>
  );
}

/** 청구 목록(탭·페이지), 청구내역 엑셀(가린 표), 일괄 전송 점검 */
export function ClaimsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClaimTab>('all');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useListClaimsPageQuery({ tab, limit: PAGE, offset: page * PAGE });
  const [exportClaims, exporting] = useLazyExportClaimsQuery();
  const [check, checking] = useCheckClaimsBulkSendMutation();
  const total = list.currentData?.total ?? 0;

  async function onExport() {
    setError(null);
    try {
      const { rows } = await exportClaims({ tab }).unwrap();
      downloadText(claimRowsToCsv(rows), `청구내역-${CLAIM_TAB_LABELS[tab]}.csv`);
    } catch (e) {
      setError(errorOf(e).message);
    }
  }
  async function onCheck() {
    setError(null);
    try {
      setPlan(await check({ body: { ids: picked } }).unwrap());
    } catch (e) {
      setError(errorOf(e).message);
    }
  }
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <>
      <PageHeader
        title="청구"
        actions={
          <>
            <Button variant="secondary" onClick={() => void onExport()} disabled={exporting.isFetching}>
              엑셀 내보내기
            </Button>
            <Button onClick={() => navigate('/claims/new')}>청구 작성</Button>
          </>
        }
      />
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
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      {picked.length > 0 ? (
        <div className={styles.bulkBar}>
          <span className={pageStyles.muted}>{picked.length}건 고름</span>
          <Button variant="secondary" onClick={() => void onCheck()} disabled={checking.isLoading}>
            일괄 전송 점검
          </Button>
          <Button variant="ghost" onClick={() => (setPicked([]), setPlan(null))}>
            선택 해제
          </Button>
        </div>
      ) : null}
      {plan ? (
        <Panel title="일괄 전송 점검">
          <p className={pageStyles.muted}>
            보낼 수 있음 {plan.send.length}건 · 다시 보낼 것 {plan.retry.length}건 · 못 보냄 {plan.skipped.length}건
            (보험사 {plan.targetCount}곳, 한 번에 {plan.max}건까지). 전송은 각 청구 화면에서 합니다.
          </p>
          <PlanList label="보낼 수 있음" items={plan.send} />
          <PlanList label="다시 보낼 것(실패한 보험사만)" items={plan.retry} />
          {plan.skipped.length > 0 ? (
            <>
              <h3 className={pageStyles.subtitle}>못 보냄</h3>
              <ul className={pageStyles.bullets} aria-label="못 보냄">
                {plan.skipped.map((s) => (
                  <li key={s.id}>
                    {s.claimNo}번 · {s.insuredName}: {CLAIM_BULK_SKIP_LABELS[s.reason]}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Panel>
      ) : null}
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
              <li key={c.id} className={styles.pickRow}>
                <input
                  type="checkbox"
                  aria-label={`${c.claimNo}번 고르기`}
                  checked={picked.includes(c.id)}
                  onChange={() => toggle(c.id)}
                />
                <Link to={`/claims/${c.id}`} className={pageStyles.row}>
                  <span className={pageStyles.spread}>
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
