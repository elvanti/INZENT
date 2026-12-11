import { describe, expect, it } from 'vitest';
import { evaluateDisclosure } from '@inzent/shared';
import { disclosureSummaryText } from '../../../src/features/disclosure/model/summary';

describe('고지의무 복사 요약', () => {
  it('질문별 확인 안내도 붙인다(E2 아니오여도 그 전 5년 입원·수술은 고객 확인)', () => {
    const report = evaluateDisclosure(
      { basic: [], detail: [], prescriptions: [], summary: [], printedOn: null, warnings: [] },
      { referenceDate: '2026-12-01' },
    );
    const e2 = report.simplified.find((q) => q.id === 'E2')!;
    expect(e2.answer).toBe('아니오');
    const text = disclosureSummaryText(report);
    expect(text).toContain('※ 심평원 진료정보는 최근 5년치만 나온다. 그 이전 입원·수술은 고객에게 확인한다.');
  });
});
