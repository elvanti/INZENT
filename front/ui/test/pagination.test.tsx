// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pagination } from '../src';
import { pageItems } from '../src/molecules/pagination/Pagination';

afterEach(cleanup);

describe('Pagination', () => {
  it('한 쪽뿐이면 그리지 않는다', () => {
    const { container } = render(<Pagination page={0} pageCount={1} onChange={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('지금 쪽 둘레 세 개 + 떨어진 첫·끝 쪽은 …로(시안: 1 2 3 … 16), 끝에서는 이전·다음을 막는다', () => {
    const onChange = vi.fn();
    const { rerender, container } = render(<Pagination page={5} pageCount={9} onChange={onChange} />);
    const nums = () => screen.getAllByRole('button', { name: /쪽$/ }).map((b) => b.textContent);
    const gaps = () => container.querySelectorAll('nav > span[aria-hidden="true"]').length;
    expect(nums()).toEqual(['1', '5', '6', '7', '8', '9']);
    expect(gaps()).toBe(1);
    expect(screen.getByRole('button', { name: '6쪽' }).getAttribute('aria-current')).toBe('page');
    // 이전·다음은 아이콘만 보이지만 이름은 그대로 읽힌다
    expect(screen.getByRole('button', { name: '다음' }).textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(onChange).toHaveBeenLastCalledWith(6);
    rerender(<Pagination page={8} pageCount={9} onChange={onChange} />);
    expect(nums()).toEqual(['1', '7', '8', '9']);
    expect((screen.getByRole('button', { name: '다음' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<Pagination page={0} pageCount={16} onChange={onChange} />);
    expect(nums()).toEqual(['1', '2', '3', '16']);
    expect(gaps()).toBe(1);
    expect((screen.getByRole('button', { name: '이전' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('한 쪽만 비면 … 대신 그 쪽을 보인다', () => {
    expect(pageItems(1, 5, 3)).toEqual([0, 1, 2, 3, 4]);
    expect(pageItems(2, 7, 3)).toEqual([0, 1, 2, 3, null, 6]);
    expect(pageItems(3, 7, 3)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(pageItems(4, 7, 3)).toEqual([0, null, 3, 4, 5, 6]);
    expect(pageItems(0, 3, 3)).toEqual([0, 1, 2]);
  });
});
