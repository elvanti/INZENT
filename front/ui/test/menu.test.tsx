// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Menu } from '../src/molecules/menu';

afterEach(cleanup);

describe('Menu(더 보기)', () => {
  it('열면 첫 항목에 포커스, 화살표로 옮기고 고르면 닫고 단추로 돌아간다', () => {
    const edit = vi.fn();
    const del = vi.fn();
    render(
      <Menu
        label="더 보기"
        items={[
          { label: '내용 수정', onSelect: edit },
          { label: '되돌리기', onSelect: () => {}, disabled: true },
          { label: '청구 삭제', onSelect: del, tone: 'danger' },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: '더 보기' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '내용 수정' }));
    // 꺼진 항목은 건너뛴다
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '청구 삭제' }));
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '내용 수정' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '청구 삭제' }));
    expect(del).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('Esc·바깥 누르기로 닫는다', () => {
    render(<Menu label="더 보기" items={[{ label: '내용 수정', onSelect: () => {} }]} />);
    const trigger = screen.getByRole('button', { name: '더 보기' });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
