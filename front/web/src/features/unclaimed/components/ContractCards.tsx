import { useState } from 'react';
import { Link } from 'react-router';
import { formatExactWon, isActiveStatus, type InsuranceContract } from '@inzent/shared';
import { Badge, Button } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { contractsOf } from '../model/customerFlow';
import type { CustomerSubmission } from '../useCustomerSubmission';
import styles from '@inzent/ui/styles/cards.module.css';

/** 카드에 처음 보이는 특약 줄 수 */
const FIRST_RIDERS = 5;

/** 월 보험료를 모르면(보험료·주기 없음) 합계에서 빠지므로 카드도 '보험료 정보 없음'으로 맞춘다 */
function premiumText(c: InsuranceContract): string {
  if (c.premium === null || c.monthlyPremium === null || !c.paymentCycle) return '보험료 정보 없음';
  const cycle = c.paymentCycle;
  // '월 ○원'은 매달 내는 월납만(3개월납 등은 1회 금액 그대로)
  const head =
    c.monthlyPremium === c.premium && /월/.test(cycle) ? `월 ${formatExactWon(c.premium)}` : formatExactWon(c.premium);
  const period = c.paymentPeriod ? (c.paymentPeriod.endsWith('납') ? c.paymentPeriod : `${c.paymentPeriod}납`) : '';
  return [head, cycle, period].filter(Boolean).join(' · ');
}

function ContractCard({ c }: { c: InsuranceContract }) {
  const [all, setAll] = useState(false);
  const riders = all ? c.riders : c.riders.slice(0, FIRST_RIDERS);
  const more = c.riders.length - FIRST_RIDERS;
  return (
    <li className={styles.card} aria-label={`${c.insurerName} ${c.productName}`}>
      <div className={styles.head}>
        <span className={styles.insurer}>{c.insurerName}</span>
        <Badge tone={c.active ? 'success' : 'neutral'}>{c.status || '정상'}</Badge>
        {c.insuredIsSelf ? null : <Badge tone="info">피보험자 다름</Badge>}
        {c.renewal ? <Badge tone="neutral">갱신형</Badge> : null}
      </div>
      <p className={styles.name}>{c.productName}</p>
      <p className={styles.meta}>
        {c.startDate ?? '시작일 모름'} ~ {c.endDate ?? (c.lifetime ? '종신' : '만기일 모름')}
      </p>
      <p className={styles.meta}>{premiumText(c)}</p>
      {riders.length ? (
        <ul className={styles.riders} aria-label="특약">
          {riders.map((r, i) => (
            <li key={i}>
              {r.name} · {formatExactWon(r.amount)}
              {isActiveStatus(r.status) ? '' : ` · ${r.status}`}
            </li>
          ))}
        </ul>
      ) : null}
      {!all && more > 0 ? (
        <div>
          <Button variant="ghost" onClick={() => setAll(true)}>
            특약 {more}개 더 보기
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** [가입내역] 탭 [보험 내역] 안: 고객 링크 조회(내보험다보여)로 받은 가진 보험 카드(구역 테두리·제목은 탭이 둔다) */
export function ContractCards({ customerId, data }: { customerId: string; data: CustomerSubmission }) {
  if (data.kind === 'loading') return <p role="status">가진 보험을 여는 중…</p>;
  if (data.kind === 'error') return null; // 오류는 탭 묶음이 한 번만 알린다
  const contracts = data.kind === 'ok' ? contractsOf(data.submission) : null;
  if (!contracts)
    return (
      <div className={page.stack}>
        <p className={page.muted}>
          {data.kind === 'none'
            ? '고객 링크로 조회하면 가진 보험이 여기에 나옵니다.'
            : '다시 조회하면 가진 보험이 보입니다.'}
        </p>
        {/* 메뉴에서 보장분석을 뺐다: 조회 결과가 없어도 증권 글을 붙여 넣어 분석할 수 있게 여기서 연다 */}
        <p>
          <Link to="/coverage">증권 글을 붙여 넣어 보장분석 →</Link>
        </p>
      </div>
    );
  const live = contracts.filter((c) => c.active);
  const ended = contracts.filter((c) => !c.active);
  const monthly = live.filter((c) => c.insuredIsSelf).reduce((a, c) => a + (c.monthlyPremium ?? 0), 0);
  const fetched = data.kind === 'ok' ? data.submission.fetchedAt.slice(0, 10) : '';
  return (
    <div className={page.stack}>
      <p className={page.muted}>
        {`가진 보험 · 내보험다보여 ${fetched} 조회 · 정상 ${live.length}건 · 월 보험료 합계 ${formatExactWon(monthly)}`}
      </p>
      <ul className={styles.list} aria-label="정상 계약">
        {live.map((c, i) => (
          <ContractCard key={i} c={c} />
        ))}
      </ul>
      {ended.length ? (
        <details>
          <summary>해지·만기 계약 {ended.length}건</summary>
          <ul className={styles.list} aria-label="해지·만기 계약">
            {ended.map((c, i) => (
              <ContractCard key={i} c={c} />
            ))}
          </ul>
        </details>
      ) : null}
      <p>
        <Link to={`/coverage?customer=${customerId}`}>이 조회 결과로 보장분석 →</Link>
      </p>
    </div>
  );
}
