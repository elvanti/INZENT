import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  claimedKeys,
  dismissedKeys,
  emptyDecisions,
  parseDecisions,
} from '../../../src/features/unclaimed/model/decisions';

// 결정 묶음(spec §4.3): { version: 1, decisions: { [candidateKey]: { decision, decidedAt, claimId? } } }
const AT = '2026-12-08T00:00:00.000Z';

describe('결정 묶음', () => {
  it('빈 묶음 + 해당 없음 → dismissedKeys 에 그 key, 되돌리기 → 빠진다', () => {
    const a = applyChanges(emptyDecisions(), { k1: { decision: 'not_applicable', decidedAt: AT } });
    expect(dismissedKeys(a)).toEqual(['k1']);
    const b = applyChanges(a, { k1: null });
    expect(dismissedKeys(b)).toEqual([]);
    expect(b.decisions).toEqual({});
  });

  it('청구는 목록에 남기고(dismissed 아님) 표시만 한다', () => {
    const a = applyChanges(emptyDecisions(), { k2: { decision: 'claim', decidedAt: AT } });
    expect(dismissedKeys(a)).toEqual([]);
    expect(claimedKeys(a)).toEqual(['k2']);
  });

  it('409 합치기: 서버 {a:claim} + 내 변경 {b:not_applicable} → 둘 다, 같은 key 는 내 변경 우선', () => {
    const server = applyChanges(emptyDecisions(), {
      a: { decision: 'claim', decidedAt: AT },
      b: { decision: 'claim', decidedAt: AT },
    });
    const merged = applyChanges(server, { b: { decision: 'not_applicable', decidedAt: AT } });
    expect(merged.decisions.a?.decision).toBe('claim');
    expect(merged.decisions.b?.decision).toBe('not_applicable');
    expect(server.decisions.b?.decision).toBe('claim'); // 원본은 그대로
  });

  it('읽기: 모양이 틀린 항목은 버리고, 버전이 다르면 빈 묶음', () => {
    const p = parseDecisions({
      version: 1,
      decisions: { ok: { decision: 'claim', decidedAt: AT }, bad: { decision: 'maybe' }, worse: 3 },
    });
    expect(Object.keys(p.decisions)).toEqual(['ok']);
    expect(parseDecisions({ version: 2, decisions: {} })).toEqual(emptyDecisions());
    expect(parseDecisions(null)).toEqual(emptyDecisions());
  });
});
