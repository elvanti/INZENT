// 미청구 보험금 찾기 조립. 진료 자료 → 사건 → 계약별 판정 → 받은 건 대조 → 실손 중복 정리 → 정렬. 설계 §5.1·5.4.
import { buildFixedEvents, buildSilsonEvents, dedupeVisits } from './events.js';
import { evaluatePolicy, tierOf, type DraftCandidate } from './evaluate.js';
import { applyPaidAndClaims } from './match-paid.js';
import { ruleFor } from './rules.js';
import type { ExcludedCandidate, UnclaimedInput, UnclaimedPolicy, UnclaimedResult } from './types.js';

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const DUPLICATE_CHECK = '중복 가입: 비례 보상';

/** 같은 사건(날짜·기관·종료일)에 실손 후보가 여러 계약이면 금액이 가장 작은 하나만 남긴다. */
function mergeDuplicateSilson(cands: DraftCandidate[], startOf: ReadonlyMap<string, string>): DraftCandidate[] {
  const groups = new Map<string, DraftCandidate[]>();
  for (const c of cands) {
    if (c.standardCode !== 'SILSON') continue;
    const k = `${c.event.date}|${c.event.provider}|${c.event.endDate}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const dropped = new Set<DraftCandidate>();
  const replaced = new Map<DraftCandidate, DraftCandidate>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // 금액을 아는 후보가 있으면 그중 최소, 모두 모르면 가장 먼저 가입한 계약. 동률은 계약 id 순.
    const known = group.filter((c) => c.estimate.amount !== null);
    const pool = known.length > 0 ? known : group;
    const best = [...pool].sort(
      (a, b) =>
        (known.length > 0 ? a.estimate.amount! - b.estimate.amount! : 0) ||
        cmp(startOf.get(a.policyId) ?? '', startOf.get(b.policyId) ?? '') ||
        cmp(a.policyId, b.policyId),
    )[0]!;
    for (const c of group) if (c !== best) dropped.add(c);
    const checks = best.checks.includes(DUPLICATE_CHECK) ? best.checks : [...best.checks, DUPLICATE_CHECK];
    replaced.set(best, { ...best, checks, tier: tierOf(checks) });
  }
  return cands.filter((c) => !dropped.has(c)).map((c) => replaced.get(c) ?? c);
}

/** 정렬: 기한 임박 → 기한 가까운 순 → 예상 금액 큰 순(모름은 마지막) → key. */
function compareCandidates(a: DraftCandidate, b: DraftCandidate): number {
  if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
  if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
  const x = a.estimate.amount;
  const y = b.estimate.amount;
  if (x !== y) {
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  }
  return cmp(a.key, b.key);
}

function notEvaluatedOf(policies: readonly UnclaimedPolicy[]): UnclaimedResult['notEvaluated'] {
  const out: UnclaimedResult['notEvaluated'] = [];
  for (const p of policies) {
    for (const r of p.riders) {
      if (ruleFor(r.standardCode) !== null) continue;
      out.push({
        policyId: p.policyId,
        riderId: r.riderId,
        riderName: r.riderName,
        reason: r.standardCode.startsWith('ETC_') ? '보류 항목' : '판정 규칙 없음',
      });
    }
  }
  return out.sort((a, b) => cmp(a.policyId, b.policyId) || cmp(a.riderId, b.riderId));
}

export function findUnclaimed(input: UnclaimedInput): UnclaimedResult {
  const visits = dedupeVisits(input.visits);
  const dates = visits.map((v) => v.date).sort(cmp);
  const dataRange = { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };

  const silsonEvents = buildSilsonEvents(visits, input.today);
  const fixedEvents = buildFixedEvents(visits, input.procedures, input.today);

  let cands: DraftCandidate[] = [];
  const excluded: ExcludedCandidate[] = [];
  for (const policy of input.policies) {
    for (const ev of evaluatePolicy(policy, silsonEvents, fixedEvents, visits, dataRange.from, input.today)) {
      if ('excluded' in ev) {
        excluded.push(ev.excluded);
        continue;
      }
      const c = ev.candidate;
      // 실손은 가입금액이 없어 ±10% 비교는 추정액으로 한다(0 을 넘기면 가입금액 일치 판정이 안 걸린다).
      const riderAmount =
        c.standardCode === 'SILSON' ? 0 : (policy.riders.find((r) => r.riderId === c.riderId)?.amount ?? 0);
      const r = applyPaidAndClaims(c, policy, input, riderAmount);
      if ('excluded' in r) excluded.push(r.excluded);
      else cands.push(r.candidate);
    }
  }

  cands = mergeDuplicateSilson(cands, new Map(input.policies.map((p) => [p.policyId, p.startDate])));
  cands.sort(compareCandidates);
  excluded.sort((a, b) => cmp(a.key, b.key) || cmp(a.reason, b.reason));

  const totals = { claimable: 0, needsCheck: 0 };
  for (const c of cands) {
    if (c.estimate.amount === null) continue;
    if (c.tier === 'claimable') totals.claimable += c.estimate.amount;
    else totals.needsCheck += c.estimate.amount;
  }

  return {
    candidates: cands,
    excluded,
    notEvaluated: notEvaluatedOf(input.policies),
    paymentCheck: input.payments === null ? 'unavailable' : 'checked',
    dataRange,
    totals,
  };
}
