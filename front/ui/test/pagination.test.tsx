// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pagination } from '../src';

afterEach(cleanup);

describe('Pagination', () => {
  it('한 쪽뿐이면 그리지 않는다', () => {
    const { container } = render(<Pagination page={0} pageCount={1} onChange={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('지금 쪽을 가운데 두고 다섯 개만, 끝에서는 이전·다음을 막는다', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Pagination page={5} pageCount={9} onChange={onChange} />);
    const nums = () => screen.getAllByRole('button', { name: /쪽$/ }).map((b) => b.textContent);
    expect(nums()).toEqual(['4', '5', '6', '7', '8']);
    expect(screen.getByRole('button', { name: '6쪽' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(onChange).toHaveBeenLastCalledWith(6);
    rerender(<Pagination page={8} pageCount={9} onChange={onChange} />);
    expect(nums()).toEqual(['5', '6', '7', '8', '9']);
    expect((screen.getByRole('button', { name: '다음' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<Pagination page={0} pageCount={9} onChange={onChange} />);
    expect((screen.getByRole('button', { name: '이전' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
