// 해지·실효 계약: 내보험다보여는 상태만 주고 해지·실효일은 주지 않는다. 설계사가 보험사에서 확인해 넣은 날을 판정에 쓴다.
import type { PaidRecord, UnclaimedPolicy } from '@inzent/shared';

/**
 * 설계사가 넣은 해지·실효일을 계약 종료일로 쓴다(원래 종료일 = 만기일보다 이르면). 날을 알았으니 '해지일 모름' 상태는 뗀다:
 * 그날 앞 사고는 일반 목록으로 가고, 뒤 사고는 엔진이 계약 기간 밖으로 뺀다.
 * 키가 특약 id(riderId)면 그 특약(소멸 보장)의 종료일로 쓴다. 계약은 정상이고 특약만 끝난 경우.
 */
export function withPolicyEnds(
  policies: readonly UnclaimedPolicy[],
  ends: Readonly<Record<string, string>> | undefined,
): UnclaimedPolicy[] {
  if (!ends) return [...policies];
  const earlier = (a: string | null | undefined, b: string) => (a != null && a < b ? a : b);
  return policies.map((p) => {
    const end = p.status && ends[p.policyId];
    const riders = p.riders.map((r) => {
      const re = ends[r.riderId];
      if (!re || !r.status) return r;
      const next = { ...r, endDate: earlier(r.endDate, re) };
      delete next.status;
      return next;
    });
    const changed = riders.some((r, i) => r !== p.riders[i]);
    if (!end && !changed) return p;
    const next: UnclaimedPolicy = { ...p, riders };
    if (end) {
      next.endDate = earlier(p.endDate, end);
      delete next.status;
    }
    return next;
  });
}

/**
 * 같은 보험사 실손 지급 기록의 가장 늦은 사고일. 그날 사고에 보험금을 줬으니 그때까지는 계약이 살아 있었다는 참고값이다
 * (지급 기록에 증권번호가 없어 보험사 단위로만 본다). 없으면 null
 */
export function aliveAtLeastUntil(policy: UnclaimedPolicy, payments: readonly PaidRecord[] | null): string | null {
  let last: string | null = null;
  for (const p of payments ?? [])
    if (p.insurerName === policy.insurerName && p.accidentDate && (!last || p.accidentDate > last))
      last = p.accidentDate;
  return last;
}
