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

import { DatePicker as FullDatePicker, maskDate } from '../src/molecules/date-picker';

describe('DatePicker(완성형)', () => {
  function H({ min, max }: { min?: string; max?: string }) {
    const [v, setV] = useState<string | null>(null);
    return (
      <>
        <FullDatePicker value={v} onChange={setV} min={min} max={max} aria-label="날짜" />
        <output data-testid="fv">{String(v)}</output>
      </>
    );
  }
  it('마스크와 붙여넣기', () => {
    expect(maskDate('19900704')).toBe('1990-07-04');
    expect(maskDate('1990.07.04')).toBe('1990-07-04');
    render(<H />);
    const input = screen.getByLabelText('날짜') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '199007' } });
    expect(input.value).toBe('1990-07');
    fireEvent.change(input, { target: { value: '19900704' } });
    expect(input.value).toBe('1990-07-04');
    expect(screen.getByTestId('fv').textContent).toBe('1990-07-04');
  });
  it('범위 밖 입력은 반영하지 않고 비우면 null', () => {
    render(<H min="2020-01-01" max="2020-12-31" />);
    const input = screen.getByLabelText('날짜') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '20190101' } });
    expect(screen.getByTestId('fv').textContent).toBe('null');
    fireEvent.change(input, { target: { value: '20200601' } });
    expect(screen.getByTestId('fv').textContent).toBe('2020-06-01');
    fireEvent.click(screen.getByRole('button', { name: '날짜 지우기' }));
    expect(screen.getByTestId('fv').textContent).toBe('null');
  });
  it('ArrowDown으로 달력이 열리고 연·월 드롭다운이 있다', () => {
    render(<H />);
    fireEvent.keyDown(screen.getByLabelText('날짜'), { key: 'ArrowDown' });
    expect(screen.getAllByRole('combobox').length).toBe(2);
  });
});
