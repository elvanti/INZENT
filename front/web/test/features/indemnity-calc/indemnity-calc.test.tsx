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

  it('5세대: 비중증 통원 의원 급여 30%, 중증으로 바꾸면 20%, 비중증 도수는 보장 제외 안내', () => {
    render(<IndemnityCalcPage />);
    expect(screen.queryByRole('radiogroup', { name: '중증 여부' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '5세대(2026.5~)' }));
    fireEvent.change(screen.getByLabelText('급여 본인부담금(원)'), { target: { value: '100000' } });
    expect(screen.getByTestId('total-payout').textContent).toBe('70,000원');
    fireEvent.click(screen.getByRole('radio', { name: /^중증/ }));
    expect(screen.getByTestId('total-payout').textContent).toBe('80,000원');
    fireEvent.click(screen.getByRole('radio', { name: '비중증' }));
    fireEvent.change(screen.getByLabelText('도수·체외충격파·증식치료(원)'), { target: { value: '100000' } });
    expect(screen.getByTestId('total-payout').textContent).toBe('70,000원');
    expect(screen.getByText(/비중증 비급여에서 도수·체외충격파·증식치료와 비급여 주사는 보장하지 않습니다/)).toBeTruthy();
  });

  it('5세대 통원: 급여 총액을 넣으면 실제 건강보험 부담률로 계산한다', () => {
    render(<IndemnityCalcPage />);
    expect(screen.queryByLabelText(/급여 총액/)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '5세대(2026.5~)' }));
    fireEvent.click(screen.getByRole('radio', { name: '병원' }));
    fireEvent.change(screen.getByLabelText('급여 본인부담금(원)'), { target: { value: '120000' } });
    fireEvent.change(screen.getByLabelText('처방조제(약국) 본인부담금(원)'), { target: { value: '30000' } });
    expect(screen.getByTestId('total-payout').textContent).toBe('90,000원');
    fireEvent.change(screen.getByLabelText(/급여 총액/), { target: { value: '400000' } });
    expect(screen.getByTestId('total-payout').textContent).toBe('93,750원');
  });

  it('처방조제는 통원에만 입력한다', () => {
    render(<IndemnityCalcPage />);
    expect(screen.getByLabelText('처방조제(약국) 본인부담금(원)')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '입원' }));
    expect(screen.queryByLabelText('처방조제(약국) 본인부담금(원)')).toBeNull();
  });
});
