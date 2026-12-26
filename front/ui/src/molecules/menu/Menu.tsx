// 단추를 누르면 아래로 펼치는 작은 메뉴(시안 08 청구 상세의 [더 보기]).
// Radix DropdownMenu 를 쓰지 않는 이유: 모달 모드의 스크롤 잠금이 <style> 를 넣어 엄격 CSP(style-src 'self')에 막힌다(Dialog 와 같은 이유).
// 메뉴 패턴(WAI-ARIA menu button): 열면 첫 항목에 포커스, 위아래 화살표·Home·End 로 옮기고 Esc·바깥 누르기·Tab 으로 닫는다.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, type ButtonVariant } from '../../atoms/button';
import styles from './Menu.module.css';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  /** danger: 빨간 글자(취소·삭제처럼 되돌리기 어려운 일) */
  tone?: 'danger';
  disabled?: boolean;
}

export interface MenuProps {
  /** 단추 글자 */
  label: ReactNode;
  items: readonly MenuItem[];
  variant?: ButtonVariant;
  className?: string;
}

export function Menu({ label, items, variant = 'outline', className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const enabled = () => [
    ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
  ];

  useEffect(() => {
    if (!open) return;
    enabled()[0]?.focus();
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const all = enabled();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => {
      e.preventDefault();
      all[(i + all.length) % all.length]?.focus();
    };
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'Tab') close(false);
    else if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
  };

  return (
    <div ref={root} className={[styles.root, className].filter(Boolean).join(' ')}>
      <Button
        ref={trigger}
        variant={variant}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </Button>
      {open ? (
        <ul id={id} ref={list} role="menu" className={styles.list} onKeyDown={onKeyDown}>
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                className={styles.item}
                data-tone={item.tone}
                disabled={item.disabled}
                onClick={() => {
                  close(true);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
