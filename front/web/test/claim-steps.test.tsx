// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaimSteps } from '../src/features/claims/components/ClaimSteps';
import { claimStepOf } from '../src/features/claims/model/steps';

afterEach(cleanup);

describe('청구 단계', () => {
  it('상태를 단계 번호로 바꾼다(취소는 단계 없음)', () => {
    expect(
      (['draft', 'awaiting_signature', 'signed', 'document_ready', 'sending', 'failed', 'sent', 'canceled'] as const).map(claimStepOf),
    ).toEqual([0, 1, 2, 3, 3, 3, 4, null]);
  });
  it('지금 단계에 aria-current, 앞 단계는 완료로 그린다', () => {
    render(<ClaimSteps status="signed" />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.dataset.state)).toEqual(['done', 'done', 'current', 'todo', 'todo']);
    expect(items[2]!.getAttribute('aria-current')).toBe('step');
  });
  it('전송 완료면 모두 완료, 취소면 그리지 않는다', () => {
    const { container, rerender } = render(<ClaimSteps status="sent" />);
    expect(screen.getAllByRole('listitem').every((li) => li.dataset.state === 'done')).toBe(true);
    rerender(<ClaimSteps status="canceled" />);
    expect(container.querySelector('ol')).toBeNull();
  });
});
