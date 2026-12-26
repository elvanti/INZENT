import { useEffect, type RefObject } from 'react';

/** 열려 있는 동안 root 바깥을 누르거나 Esc 를 누르면 닫는다(위치 계산이 필요 없는 붙박이 메뉴라 Radix Popover 대신 직접 둔다) */
export function useDismiss(open: boolean, close: () => void, rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, rootRef]);
}
