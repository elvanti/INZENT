// 미청구 예상 금액 글자(고객 상세 요약·카드, 고객 목록 할 일이 같이 쓴다).
import type { UnclaimedResult } from '@yuzu/shared';

/** 예상 금액 합: 실손 청구 가능 + 정액 확인 필요(금액 있는 것만) */
export const unclaimedAmount = (r: UnclaimedResult) => r.totals.claimable + r.totals.needsCheck;

/** '48만원'(만 원 단위 반올림). 만 원이 안 되면 원 단위 그대로 */
export function manwon(amount: number): string {
  if (amount < 10_000) return `${Math.round(amount).toLocaleString('ko-KR')}원`;
  return `${Math.round(amount / 10_000).toLocaleString('ko-KR')}만원`;
}
