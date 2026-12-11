import type { InsurancePolicy } from '@inzent/shared';
import { formatKoreanWon } from '@inzent/shared';
import { Badge } from '@inzent/ui';
import cards from '@inzent/ui/styles/cards.module.css';
import { maskRrn } from '../model/analysis';

/** 보장분석 [가입내역]: 분석에 쓴 증권을 [가입내역] 탭과 같은 카드로(2026-12-11 사용자 요청). 특약은 원문 · 분류 · 금액 */
export function PolicyCards({ policies }: { policies: readonly InsurancePolicy[] }) {
  return (
    <ul className={cards.list} aria-label="가입 증권">
      {policies.map((p) => (
        <li key={p.policyId} className={cards.card} aria-label={maskRrn(p.productName)}>
          <div className={cards.head}>
            <Badge tone={p.status === '유지' ? 'success' : 'neutral'}>{p.status}</Badge>
            {p.renewalType === '갱신형' ? <Badge tone="neutral">갱신형</Badge> : null}
          </div>
          <p className={cards.name}>{maskRrn(p.productName) || '상품명 모름'}</p>
          {p.startDate || p.endDate ? (
            <p className={cards.meta}>
              {p.startDate || '시작일 모름'} ~ {p.endDate || '만기일 모름'}
            </p>
          ) : null}
          <p className={cards.meta}>
            {p.monthlyPremium > 0 ? `월 ${p.monthlyPremium.toLocaleString('ko-KR')}원` : '보험료 정보 없음'}
          </p>
          {p.riders.length ? (
            <ul className={cards.riders} aria-label="특약">
              {p.riders.map((r) => (
                <li key={r.riderId}>
                  {maskRrn(r.originalRawName)} · {r.isMatched ? r.riderName : '미분류'} ·{' '}
                  {formatKoreanWon(r.coverageAmount)}
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
