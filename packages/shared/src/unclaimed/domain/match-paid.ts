// 후보를 이미 받은 보험금·이전 청구·'대상 아님' 표시와 대어 본다. 설계 §5.6.
import { addDays, overlaps } from '../../hira-disclosure/dates.js';
import { UNCLAIMED_COMMON } from './rules.js';
import { decisionKeysOf, tierOf, won, type DraftCandidate } from './evaluate.js';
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

function drop(
  c: DraftCandidate,
  reason: ExcludedCandidate['reason'],
  detail: string,
  key: string = c.key,
): { excluded: ExcludedCandidate } {
  return {
    excluded: {
      key,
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
 * 후보 하나를 대조한다. 지급 내역(실손 지급뿐)은 실손 후보에만 대어 확인 필요로 낮추고,
 * 정액 후보에는 근거에 참고로만 남긴다(실손·정액은 따로 청구했을 수 있다). 입력 후보는 바꾸지 않는다.
 */
export function applyPaidAndClaims(
  c: DraftCandidate,
  policy: UnclaimedPolicy,
  input: Pick<UnclaimedInput, 'payments' | 'priorClaims' | 'dismissedKeys'> & { liveKeys?: ReadonlySet<string> },
): { candidate: DraftCandidate } | { excluded: ExcludedCandidate } {
  // 저장된 key(옛 형식일 수 있음)로 내야 되돌리기가 그 결정을 지운다
  const dismissed = decisionKeysOf(c, input.liveKeys).find((k) => input.dismissedKeys.includes(k));
  if (dismissed !== undefined) return drop(c, 'dismissed', '대상 아님으로 뺀 항목', dismissed);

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
  const reasons = [...c.reasons];
  const samePaid = (input.payments ?? []).filter((p) => normalizeInsurerName(p.insurerName) === insurer);

  if (c.standardCode !== 'SILSON') {
    // 지급 내역은 실손 지급뿐이다. 실손만 청구하고 정액은 안 했을 수 있어 정액 후보를 낮추지 않고 참고로만 남긴다.
    for (const p of samePaid) {
      if (p.accidentDate === null || p.accidentDate < start || p.accidentDate > end) continue;
      const note = `같은 사고로 실손 지급 있음(${p.paidDate ?? p.accidentDate}) — 정액 청구 여부는 따로 확인`;
      if (!reasons.includes(note)) reasons.push(note);
    }
  } else {
    for (const p of samePaid) {
      if (p.accidentDate !== null) {
        if (p.accidentDate < start || p.accidentDate > end) continue;
        add(`사건 기간 중 ${p.amount === null ? '' : `${won(p.amount)} `}실손 지급 있음 — 포함 여부 확인`);
        if (p.amount !== null && estimate !== null && estimate > 0 && Math.abs(p.amount - estimate) <= estimate * tol) {
          add('이 실손으로 받은 것으로 보임');
        }
      } else if (p.paidDate !== null && p.paidDate >= start && p.paidDate <= lookaheadEnd) {
        add('지급 내역과 대조 불확실');
      }
    }
  }

  if (checks.length === c.checks.length && reasons.length === c.reasons.length) return { candidate: c };
  return { candidate: { ...c, reasons, checks, tier: tierOf(checks) } };
}
