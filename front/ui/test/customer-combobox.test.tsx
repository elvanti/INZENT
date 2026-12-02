// @vitest-environment jsdom
import './setup';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomerCombobox } from '../src/molecules/customer-combobox';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const item = { id: '1', name: '김철수', maskedPhone: '010-****-1234', consentLabel: '동의 완료', consentTone: 'success' as const };

async function open(search: (q: string) => Promise<(typeof item)[]>, extra = {}) {
  render(<CustomerCombobox search={search} value={null} onSelect={vi.fn()} {...extra} />);
  fireEvent.click(screen.getByRole('combobox'));
}

describe('CustomerCombobox', () => {
  it('250ms 디바운스 후 마지막 입력으로 한 번만 검색하고 항목을 표시', async () => {
    vi.useFakeTimers();
    const search = vi.fn().mockResolvedValue([item]);
    await open(search);
    const input = screen.getByPlaceholderText('이름 또는 전화번호');
    fireEvent.change(input, { target: { value: '김' } });
    fireEvent.change(input, { target: { value: '김철' } });
    await act(() => vi.advanceTimersByTimeAsync(249));
    expect(search).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toContain('검색 중');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('김철');
    expect(screen.getByText('김철수')).toBeTruthy();
    expect(screen.getByText('010-****-1234')).toBeTruthy();
    expect(screen.getByText('동의 완료')).toBeTruthy();
  });

  it('결과가 없으면 빈 상태와 빠른 등록 버튼', async () => {
    vi.useFakeTimers();
    const onQuickCreate = vi.fn();
    await open(vi.fn().mockResolvedValue([]), { onQuickCreate });
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(screen.getByText('검색 결과가 없습니다')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '빠른 고객 등록' }));
    expect(onQuickCreate).toHaveBeenCalledWith('');
  });

  it('늦게 도착한 이전 응답은 무시하고, 오류는 빈 결과와 구분', async () => {
    vi.useFakeTimers();
    let first!: (v: (typeof item)[]) => void;
    const search = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (first = r)))
      .mockResolvedValueOnce([{ ...item, id: '2', name: '이영희' }]);
    await open(search);
    await act(() => vi.advanceTimersByTimeAsync(250));
    fireEvent.change(screen.getByPlaceholderText('이름 또는 전화번호'), { target: { value: '이' } });
    await act(() => vi.advanceTimersByTimeAsync(250));
    await act(async () => first([item]));
    expect(screen.queryByText('김철수')).toBeNull();
    expect(screen.getByText('이영희')).toBeTruthy();
  });

  it('검색 실패 시 오류 문구(빈 결과 문구 아님)', async () => {
    vi.useFakeTimers();
    await open(vi.fn().mockRejectedValue(new Error('x')));
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(screen.getByRole('alert').textContent).toContain('검색에 실패');
    expect(screen.queryByText('검색 결과가 없습니다')).toBeNull();
  });
});
