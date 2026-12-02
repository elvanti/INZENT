// 다이얼로그(모바일 sheet 겸용) — 네이티브 <dialog>.showModal().
// Radix Dialog를 쓰지 않는 이유(TASK-097): 그 스크롤 잠금(react-remove-scroll)이 <style> 요소를 주입해 엄격 CSP(style-src 'self', 정적 호스팅이라 nonce 불가)에 막힌다.
// 브라우저가 맡는 것: 최상위 레이어, 바깥 inert(포커스 가두기), ESC(cancel). 우리가 맡는 것: 바깥 클릭 닫기, 첫 포커스·포커스 복귀,
// 스크롤 잠금(CSSOM style.overflow — CSP가 막지 않음).
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from '../../atoms/button';
import { CloseIcon } from '../../atoms/icons';
import styles from './Dialog.module.css';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** 기본 sheet. center여도 30em(480px) 미만에서는 하단 고정. */
  variant?: 'center' | 'sheet';
  /** 열릴 때 처음 포커스할 요소(파괴적 확인이면 취소 버튼) */
  initialFocus?: React.RefObject<HTMLElement | null>;
}

export function Dialog(props: DialogProps) {
  return props.open ? <OpenDialog {...props} /> : null;
}

function OpenDialog({
  onOpenChange,
  title,
  description,
  children,
  footer,
  variant = 'sheet',
  initialFocus,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const close = () => onOpenChange(false);

  useEffect(() => {
    const d = ref.current!;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', ''); // showModal이 없는 환경(jsdom 등)
    (initialFocus?.current ?? d.querySelector<HTMLElement>('[data-autofocus]'))?.focus();
    return () => {
      if (typeof d.close === 'function' && d.open) d.close();
      root.style.overflow = prevOverflow;
      if (returnTo?.isConnected) returnTo.focus();
    };
    // 열릴 때 한 번만(열린 동안 바뀌는 props로 다시 돌지 않게 의존성 비움)
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.content}
      data-variant={variant}
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      onCancel={(e) => {
        e.preventDefault(); // 닫힘은 부모 상태로만
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) close(); // 안쪽 상자 밖(배경) 클릭
      }}
    >
      <div className={styles.inner}>
        <div className={styles.head}>
          <h2 id={`${id}-title`} className={styles.title}>
            {title}
          </h2>
          <Button variant="ghost" icon={<CloseIcon />} aria-label="닫기" data-autofocus onClick={close} />
        </div>
        {description ? (
          <p id={`${id}-desc`} className={styles.description}>
            {description}
          </p>
        ) : null}
        <div className={styles.body}>{children}</div>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </dialog>
  );
}
