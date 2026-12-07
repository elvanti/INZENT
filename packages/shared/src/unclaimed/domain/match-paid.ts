// 후보를 이미 받은 보험금·이전 청구·'대상 아님' 표시와 대어 본다. 설계 §5.6.
import { addDays, overlaps } from '../../hira-disclosure/dates.js';
import { UNCLAIMED_COMMON } from './rules.js';
import { tierOf, won, type DraftCandidate } from './evaluate.js';
import type { ExcludedCandidate, UnclaimedInput, UnclaimedPolicy } from './types.js';

/** 보험사 이름 표기를 통일한다(공백·(주)·주식회사·'보험' 접미 제거, 화재해상/해상화재 정리). */
export function normalizeInsurerName(name: string): string {
  return name
    .replace(/\s+/g, '')
    .replace(/\(주\)|㈜|주식회사/g, '')
    .replace(/해상화재/g, '해상')
    .replace(/화재해상/g, '화재')
    .replace(/보험$/, '');
}

function drop(c: DraftCandidate, reason: ExcludedCandidate['reason'], detail: string): { excluded: ExcludedCandidate } {
  return {
    excluded: {
      key: c.key,
      policyId: c.policyId,
      standardCode: c.standardCode,
      label: c.label,
      eventDate: c.event.date,
      provider: c.event.provider,
      reason,
      detail,
    },
  };
}

/**
 * 후보 하나를 대조한다. 사건 기간 중 같은 보험사 지급이 있어도 다른 특약 후보는 빼지 않고 확인 필요로 낮춘다.
 * 입력 후보는 바꾸지 않는다.
 */
export function applyPaidAndClaims(
  c: DraftCandidate,
  policy: UnclaimedPolicy,
  input: Pick<UnclaimedInput, 'payments' | 'priorClaims' | 'dismissedKeys'>,
  riderAmount: number,
): { candidate: DraftCandidate } | { excluded: ExcludedCandidate } {
  if (input.dismissedKeys.includes(c.key)) return drop(c, 'dismissed', '대상 아님으로 뺀 항목');

  const insurer = normalizeInsurerName(policy.insurerName);
  const start = c.event.date;
  const end = c.event.endDate;

  const checks = [...c.checks];
  const add = (t: string): void => {
    if (!checks.includes(t)) checks.push(t);
  };

  for (const p of input.priorClaims) {
    const same = p.policyId !== null ? p.policyId === c.policyId : normalizeInsurerName(p.insurerName) === insurer;
    if (!same || !overlaps({ start, end }, { start: p.from, end: p.to })) continue;
    if (p.from <= start && p.to >= end) {
      return drop(
        c,
        'already_claimed',
        `${p.from}~${p.to} 청구 이력이 사건 전체를 덮음(${p.source === 'inzent' ? 'INZENT 청구' : '설계사 표시'})`,
      );
    }
    add(`일부 기간 청구됨(${p.from}~${p.to})`);
  }
  const lookaheadEnd = addDays(end, UNCLAIMED_COMMON.paidLookaheadDays.value);
  const tol = UNCLAIMED_COMMON.silsonPaidTolerance.value;
  const estimate = c.estimate.amount;

  for (const p of input.payments ?? []) {
    if (normalizeInsurerName(p.insurerName) !== insurer) continue;
    if (p.accidentDate !== null) {
      if (p.accidentDate < start || p.accidentDate > end) continue;
      add(`사건 기간 중 ${p.amount === null ? '' : `${won(p.amount)} `}지급 있음 — 포함 여부 확인`);
      if (p.amount !== null) {
        const silsonMatch =
          c.standardCode === 'SILSON' &&
          estimate !== null &&
          estimate > 0 &&
          Math.abs(p.amount - estimate) <= estimate * tol;
        if (silsonMatch || (c.standardCode !== 'SILSON' && p.amount === riderAmount)) {
          add('이 특약으로 받은 것으로 보임');
        }
      }
    } else if (p.paidDate !== null && p.paidDate >= start && p.paidDate <= lookaheadEnd) {
      add('지급 내역과 대조 불확실');
    }
  }

  if (checks.length === c.checks.length) return { candidate: c };
  return { candidate: { ...c, checks, tier: tierOf(checks) } };
}
