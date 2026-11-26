// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DatePicker, formatIsoDate, parseIsoDate } from '../src/shadcn';

afterEach(cleanup);

function Harness({ initial = '' }: { initial?: string }) {
  const [v, setV] = useState(initial);
  return (
    <>
      <DatePicker value={v} onChange={setV} aria-label="생년월일" />
      <output data-testid="v">{v}</output>
    </>
  );
}

describe('DatePicker', () => {
  it('달력을 열어 날짜를 고르면 YYYY-MM-DD 값이 된다', () => {
    render(<Harness initial="2026-03-10" />);
    fireEvent.click(screen.getByRole('button', { name: '달력 열기' }));
    fireEvent.click(screen.getByRole('button', { name: /15일/ }));
    expect(screen.getByTestId('v').textContent).toBe('2026-03-15');
    expect((screen.getByLabelText('생년월일') as HTMLInputElement).value).toBe('2026-03-15');
    expect(screen.queryByRole('grid')).toBeNull();
  });
  it('직접 입력은 유효한 날짜일 때만 반영한다', () => {
    render(<Harness />);
    const input = screen.getByLabelText('생년월일');
    fireEvent.change(input, { target: { value: '2026-02-31' } });
    expect(screen.getByTestId('v').textContent).toBe('');
    fireEvent.change(input, { target: { value: '1990-07-04' } });
    expect(screen.getByTestId('v').textContent).toBe('1990-07-04');
  });
  it('parse/format 왕복', () => {
    expect(formatIsoDate(parseIsoDate('2024-02-29')!)).toBe('2024-02-29');
    expect(parseIsoDate('2023-02-29')).toBeUndefined();
  });
});
