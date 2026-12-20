// 미청구 보험금 찾기 조립. 진료 자료 → 사건 → 계약별 판정 → 받은 건 대조 → 실손 중복 정리 → 정렬. 설계 §5.1·5.4.
import { buildFixedEvents, buildSilsonEvents, dedupeVisits, providerKey } from './events.js';
import { evaluatePolicy, tierOf, type DraftCandidate } from './evaluate.js';
import { applyPaidAndClaims } from './match-paid.js';
import { ruleFor } from './rules.js';
import type {
  ExcludedCandidate,
  UnclaimedCandidate,
  UnclaimedInput,
  UnclaimedPolicy,
  UnclaimedResult,
} from './types.js';

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const DUPLICATE_CHECK = '중복 가입: 비례 보상';

/** 같은 사건(날짜·기관·종료일·입원/외래)의 실손 후보 묶음 키. 같은 날 입원과 외래는 다른 사건이다 */
const silsonGroupKey = (c: DraftCandidate): string =>
  `${c.event.date}|${providerKey(c.event.provider)}|${c.event.endDate}|${c.event.careType}`;

/**
 * 같은 사건에 실손 후보가 여러 계약이면 하나만 남긴다(금액을 아는 것 중 최소, 모두 모르면 가장 먼저 가입한 계약, 동률은 계약 id).
 * 지급·청구·'대상 아님' 대조는 묶음 전원의 계약에 대해 하고, 하나라도 걸리면 남긴 후보를 뺀다.
 * 그래야 남긴 후보를 뺐을 때 다른 계약의 후보가 새 키로 다시 나타나지 않는다.
 */
function mergeSilsonGroup(
  group: DraftCandidate[],
  policyOf: ReadonlyMap<string, UnclaimedPolicy>,
  input: UnclaimedInput & { liveKeys?: ReadonlySet<string> },
): { candidate?: DraftCandidate; excluded: ExcludedCandidate[] } {
  const known = group.filter((c) => c.estimate.amount !== null);
  const pool = known.length > 0 ? known : group;
  const start = (c: DraftCandidate): string => policyOf.get(c.policyId)?.startDate ?? '';
  const kept = [...pool].sort(
    (a, b) =>
      (known.length > 0 ? a.estimate.amount! - b.estimate.amount! : 0) ||
      cmp(start(a), start(b)) ||
      cmp(a.policyId, b.policyId),
  )[0]!;

  const out: ExcludedCandidate[] = group
    .filter((c) => c !== kept)
    .map((c) => ({
      key: c.key,
      policyId: c.policyId,
      standardCode: c.standardCode,
      label: c.label,
      eventDate: c.event.date,
      provider: c.event.provider,
      reason: 'duplicate_silson' as const,
      detail: `중복 가입: ${kept.policyId} 계약 후보로 합침`,
    }));

  // 실손은 가입금액이 없어 ±10% 비교는 추정액으로 한다(0 을 넘기면 가입금액 일치 판정이 안 걸린다).
  const checks = [...kept.checks];
  const add = (t: string): void => {
    if (!checks.includes(t)) checks.push(t);
  };
  const members = [kept, ...group.filter((c) => c !== kept)];
  for (const m of members) {
    const r = applyPaidAndClaims(m, policyOf.get(m.policyId)!, input);
    if ('excluded' in r) {
      out.push({
        ...r.excluded,
        // '해당 없음'은 저장된 key 그대로(되돌리기가 그 결정을 지운다)
        key: r.excluded.reason === 'dismissed' ? r.excluded.key : kept.key,
        policyId: kept.policyId,
        standardCode: kept.standardCode,
        label: kept.label,
        eventDate: kept.event.date,
        provider: kept.event.provider,
        detail: m === kept ? r.excluded.detail : `${m.policyId} 계약 기준: ${r.excluded.detail}`,
      });
      return { excluded: out };
    }
    for (const t of r.candidate.checks) add(t);
  }
  add(DUPLICATE_CHECK);
  return { candidate: { ...kept, checks, tier: tierOf(checks) }, excluded: out };
}

/** 정렬: 기한 임박 → 기한 가까운 순 → 예상 금액 큰 순(모름은 마지막) → key. */
type Sortable = Pick<UnclaimedCandidate, 'urgent' | 'daysLeft' | 'estimate' | 'key'>;
function compareCandidates(a: Sortable, b: Sortable): number {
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

  const policyOf = new Map(input.policies.map((p) => [p.policyId, p]));
  const cands: DraftCandidate[] = [];
  const excluded: ExcludedCandidate[] = [];
  const silsonGroups = new Map<string, DraftCandidate[]>();
  for (const policy of input.policies) {
    for (const ev of evaluatePolicy(policy, silsonEvents, fixedEvents, visits, dataRange.from, input.today)) {
      if ('excluded' in ev) {
        excluded.push(ev.excluded);
        continue;
      }
      const c = ev.candidate;
      if (c.standardCode === 'SILSON') {
        const k = silsonGroupKey(c);
        silsonGroups.set(k, [...(silsonGroups.get(k) ?? []), c]);
        continue;
      }
      const r = applyPaidAndClaims(c, policy, input);
      if ('excluded' in r) excluded.push(r.excluded);
      else cands.push(r.candidate);
    }
  }
  // 지금 있는 실손 외래 후보 key. 같은 날 입원의 옛 key 가 이것과 같으면 외래 결정이므로 입원에 대지 않는다
  const liveKeys = new Set(
    [...silsonGroups.values()]
      .flat()
      .filter((c) => c.event.careType !== 'inpatient')
      .map((c) => c.key),
  );
  const silsonInput = { ...input, liveKeys };
  for (const group of silsonGroups.values()) {
    if (group.length === 1) {
      const policy = policyOf.get(group[0]!.policyId)!;
      const r = applyPaidAndClaims(group[0]!, policy, silsonInput);
      if ('excluded' in r) excluded.push(r.excluded);
      else cands.push(r.candidate);
      continue;
    }
    const m = mergeSilsonGroup(group, policyOf, silsonInput);
    excluded.push(...m.excluded);
    if (m.candidate) cands.push(m.candidate);
  }
  // 실손은 지급 내역으로 청구 여부가 보이므로 청구 가능만 보여 주고, 나머지는 이유를 남겨 excluded 로 돌린다.
  // 정액은 지급 내역이 없어 확인할 것이 있든 없든 모두 확인 필요 하나로 보여 준다(확인할 것은 checks 에).
  const candidates: UnclaimedCandidate[] = [];
  for (const c of cands) {
    if (c.standardCode !== 'SILSON') {
      candidates.push({ ...c, tier: 'needs_check' });
    } else if (input.payments !== null && c.tier === 'claimable') {
      candidates.push({ ...c, tier: 'claimable' });
    } else {
      const detail =
        input.payments === null ? '실손 지급 내역을 받지 못해 청구 여부를 알 수 없음' : c.checks.join(' · ');
      excluded.push({
        key: c.key,
        policyId: c.policyId,
        standardCode: c.standardCode,
        label: c.label,
        eventDate: c.event.date,
        provider: c.event.provider,
        reason: 'silson_not_claimable',
        detail,
      });
    }
  }
  candidates.sort(compareCandidates);
  excluded.sort((a, b) => cmp(a.key, b.key) || cmp(a.reason, b.reason));

  const totals = { claimable: 0, needsCheck: 0 };
  for (const c of candidates) {
    if (c.estimate.amount === null) continue;
    if (c.tier === 'claimable') totals.claimable += c.estimate.amount;
    else totals.needsCheck += c.estimate.amount;
  }

  return {
    candidates,
    excluded,
    notEvaluated: notEvaluatedOf(input.policies),
    paymentCheck: input.payments === null ? 'unavailable' : 'checked',
    dataRange,
    totals,
  };
}
