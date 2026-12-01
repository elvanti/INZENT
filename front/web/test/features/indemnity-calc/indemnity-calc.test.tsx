// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { render } from '@testing-library/react';
import '../../app-harness';
import { IndemnityCalcPage } from '../../../src/features/indemnity-calc';

afterEach(cleanup);

describe('실손 계산기(UX-31)', () => {
  it('면책 문구가 항상 보이고, 금액을 넣으면 예상 지급액과 줄별 내역이 나온다', () => {
    render(<IndemnityCalcPage />);
    expect(screen.getByText(/예상치이며 실제 지급액은 약관과 보험사 심사로 정해집니다/)).toBeTruthy();
    expect(screen.getByTestId('total-payout').textContent).toBe('0원');
    fireEvent.change(screen.getByLabelText('급여 본인부담금(원)'), { target: { value: '100000' } });
    expect(screen.getByTestId('total-payout').textContent).not.toBe('0원');
    expect(screen.getAllByRole('row').length).toBeGreaterThan(1);
    expect(screen.getByText(/예상치이며/)).toBeTruthy();
  });
});
