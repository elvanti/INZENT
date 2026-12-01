// @vitest-environment jsdom
// 예/아니오(boolean) 항목: 필수일 때 "아니오"로도 답할 수 있어야 한다(체크박스 하나였을 때는 막혔다 — 브라우저 점검 2026-11-29)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { validateValues } from '@bozone/shared';
import { ClaimFields } from '../src/features/claims/components/ClaimForm';
import { TEMPLATES } from '../src/features/claims/model/templates';

const nonLife = TEMPLATES.find((t) => t.id === 'non_life/v1')!.template;
afterEach(cleanup);

describe('예/아니오 항목', () => {
  it('교통사고의 "자동차보험 처리 여부"를 아니오로 고르면 false 로 저장되고 필수 검사를 통과한다', () => {
    const onValues = vi.fn();
    const values = { accident_detail_mode: 'attached' };
    const context = { accident_type: 'traffic' };
    render(<ClaimFields template={nonLife} values={values} onValues={onValues} context={context} showAll />);
    const group = screen.getByRole('radiogroup', { name: /자동차보험 처리 여부/ });
    fireEvent.click(within(group).getByRole('radio', { name: '아니오' }));
    const next = onValues.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(next.auto_insurance_processed).toBe(false);
    const r = validateValues(nonLife, next, { context });
    expect(r.issues.filter((i) => i.key === 'auto_insurance_processed')).toEqual([]);
    // 예를 고르면 true(처리 보험사가 이어서 필수)
    fireEvent.click(within(group).getByRole('radio', { name: '예' }));
    expect((onValues.mock.calls.at(-1)![0] as Record<string, unknown>).auto_insurance_processed).toBe(true);
  });
});
