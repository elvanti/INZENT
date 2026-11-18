// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ClaimForm } from '../src/features/claims/ClaimForm';
import { TEMPLATES } from '../src/features/claims/templates';

afterEach(cleanup);

describe('/claims/new 엔진 연동', () => {
  it('data/claim-templates 를 전부 로드한다', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['liability/v0', 'life/v1', 'non_life/v1', 'pet/v1']);
  });

  it('조건부 필드가 컨텍스트에 따라 토글되고 저장 안 됨 안내가 보인다', () => {
    render(<ClaimForm />);
    fireEvent.change(screen.getByLabelText('청구서 종류'), { target: { value: 'non_life/v1' } });
    expect(screen.getByRole('note').textContent).toContain('저장되지 않습니다');
    const before = screen.queryAllByTestId(/^field-/).length;
    fireEvent.change(screen.getByLabelText('accident_type'), { target: { value: 'traffic' } });
    fireEvent.change(screen.getByLabelText('insured_is_minor'), { target: { value: 'true' } });
    const after = screen.queryAllByTestId(/^field-/).length;
    expect(after).toBeGreaterThan(before);
    fireEvent.change(screen.getByLabelText('insured_is_minor'), { target: { value: 'false' } });
    fireEvent.change(screen.getByLabelText('accident_type'), { target: { value: '' } });
    expect(screen.queryAllByTestId(/^field-/).length).toBe(before);
  });

  it('입력 확인 시 필수 항목 오류가 나타난다', () => {
    render(<ClaimForm />);
    fireEvent.click(screen.getByRole('button', { name: '입력 확인' }));
    // 필드 오류는 role=alert가 아니라 aria-live=polite 영역(DESIGN_SPEC 5-2 Field), 요약은 role=status
    expect(document.querySelectorAll('[aria-invalid="true"]').length).toBeGreaterThan(0);
    expect(screen.getByRole('status').textContent).toMatch(/확인이 필요한 항목이 \d+개/);
  });
});
