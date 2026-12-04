import { useEffect, useLayoutEffect, useRef } from 'react';
import { binderThemeStyle, renderBinder, type BinderState } from '@bozone/shared';
import styles from './BinderSheet.module.css';

export interface BinderSheetHandlers {
  /** 페이지 위 '인쇄 포함/제외' 단추(렌더러가 그린 <button data-toggle-exclude>) */
  onToggleExclude?: (index: number) => void;
  /** 펫 정보 카드의 칸(contenteditable). 메모는 key 'memo' */
  onPetInput?: (key: string, value: string) => void;
  /** 펫 사진 자리를 눌렀다 */
  onPickPhoto?: () => void;
}

/**
 * 속지 페이지들. 렌더러의 HTML 문자열을 넣는다(입력값은 렌더러가 이스케이프한다).
 * CSP(style-src 'self')가 인라인 style 속성을 막으므로 렌더러는 data-style 로 주고, 여기서 CSSOM 으로 적용한다.
 */
export function BinderSheet({
  state,
  print = false,
  ...handlers
}: {
  state: BinderState;
  /** 인쇄용: 제외한 페이지와 페이지 위 막대를 빼고 그린다 */
  print?: boolean;
} & BinderSheetHandlers) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ state, handlers });
  // 아래 그리기(layout effect)보다 먼저 돌아야 새 값으로 그린다
  useLayoutEffect(() => {
    latest.current = { state, handlers };
  });

  // 미리보기에서는 펫 칸을 그 자리에서 고치므로 펫 정보만 바뀐 것으로 다시 그리지 않는다(커서가 튀지 않게)
  const { petInfo, petPhoto, ...rest } = state;
  const key = JSON.stringify(print ? { ...rest, petInfo } : rest);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const s = latest.current.state;
    el.innerHTML = renderBinder({ ...s, petPhoto }, { controls: !print });
    el.style.cssText = binderThemeStyle(s);
    for (const n of el.querySelectorAll<HTMLElement>('[data-style]')) n.style.cssText = n.dataset['style'] ?? '';
  }, [key, petPhoto, print]);

  useEffect(() => {
    const el = ref.current;
    if (!el || print) return;
    const h = () => latest.current.handlers;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      const b = t.closest<HTMLElement>('[data-toggle-exclude]');
      if (b) return h().onToggleExclude?.(Number(b.dataset['toggleExclude']));
      if (t.closest('[data-img-slot="pet_profile_photo"]')) h().onPickPhoto?.();
    };
    const onInput = (e: Event) => {
      const t = e.target as HTMLElement;
      const field = t.closest<HTMLElement>('[data-pet-field]');
      if (field) return h().onPetInput?.(field.dataset['petField'] ?? '', field.textContent ?? '');
      const memo = t.closest<HTMLElement>('[data-pet-memo]');
      // innerText 는 줄바꿈(<br>·<div>)을 살린다. jsdom 처럼 없으면 textContent
      if (memo) h().onPetInput?.('memo', memo.innerText ?? memo.textContent ?? '');
    };
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('input', onInput);
    };
  }, [print]);

  return <div ref={ref} className={styles.sheet} />;
}
