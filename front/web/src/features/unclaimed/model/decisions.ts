// 설계사 결정 묶음(spec §4.3). 후보 key 에 날짜·기관이 들어 있어 묶음 전체를 암호화한 파일 하나로 둔다.
// '해당 없음'은 판정에서 빼고(dismissedKeys), '청구'는 목록에 남기고 "청구 작성함"으로 표시만 한다.

export type Decision = 'claim' | 'not_applicable';
export interface DecisionEntry {
  decision: Decision;
  decidedAt: string;
  claimId?: string;
}
export interface DecisionSet {
  version: 1;
  decisions: Record<string, DecisionEntry>;
  /**
   * 설계사가 확인해 넣은 해지·실효일(policyId → YYYY-MM-DD). 내보험다보여는 해지일을 주지 않는다.
   * 그날 뒤 사고는 계약 기간 밖으로 빠진다
   */
  policyEnds?: Record<string, string>;
}
/** key → 새 결정, null 이면 결정 지우기(되돌리기) */
export type DecisionChanges = Record<string, DecisionEntry | null>;
/** policyId → 새 해지·실효일, null 이면 지우기 */
export type PolicyEndChanges = Record<string, string | null>;

export const emptyDecisions = (): DecisionSet => ({ version: 1, decisions: {} });

/** 변경을 얹은 새 묶음. 409 뒤 서버 묶음에 내 변경을 다시 얹을 때도 쓴다(같은 key 는 내 변경 우선) */
export function applyChanges(set: DecisionSet, changes: DecisionChanges, ends: PolicyEndChanges = {}): DecisionSet {
  const decisions = { ...set.decisions };
  for (const [k, v] of Object.entries(changes)) {
    if (v) decisions[k] = v;
    else delete decisions[k];
  }
  const policyEnds = { ...set.policyEnds };
  for (const [k, v] of Object.entries(ends)) {
    if (v) policyEnds[k] = v;
    else delete policyEnds[k];
  }
  return { version: 1, decisions, ...(Object.keys(policyEnds).length ? { policyEnds } : {}) };
}

const keysOf = (set: DecisionSet, d: Decision): string[] =>
  Object.entries(set.decisions)
    .filter(([, v]) => v.decision === d)
    .map(([k]) => k);
export const dismissedKeys = (set: DecisionSet): string[] => keysOf(set, 'not_applicable');
export const claimedKeys = (set: DecisionSet): string[] => keysOf(set, 'claim');

/** 복호화한 파일 → 묶음. 모르는 버전이면 빈 묶음, 모양이 틀린 항목은 버린다 */
export function parseDecisions(json: unknown): DecisionSet {
  const o = json as { version?: unknown; decisions?: unknown } | null;
  if (!o || o.version !== 1 || typeof o.decisions !== 'object' || o.decisions === null) return emptyDecisions();
  const out: Record<string, DecisionEntry> = {};
  for (const [k, v] of Object.entries(o.decisions as Record<string, unknown>)) {
    const e = v as Partial<DecisionEntry> | null;
    if (!e || typeof e !== 'object') continue;
    if ((e.decision !== 'claim' && e.decision !== 'not_applicable') || typeof e.decidedAt !== 'string') continue;
    out[k] = {
      decision: e.decision,
      decidedAt: e.decidedAt,
      ...(typeof e.claimId === 'string' ? { claimId: e.claimId } : {}),
    };
  }
  const ends: Record<string, string> = {};
  const rawEnds = (o as { policyEnds?: unknown }).policyEnds;
  if (rawEnds && typeof rawEnds === 'object')
    for (const [k, v] of Object.entries(rawEnds as Record<string, unknown>))
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) ends[k] = v;
  return { version: 1, decisions: out, ...(Object.keys(ends).length ? { policyEnds: ends } : {}) };
}
