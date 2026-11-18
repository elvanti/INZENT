// 다이얼로그(모바일 sheet 겸용). 포커스 트랩·ESC·바깥 클릭 닫기·포커스 복귀는 Radix 기본.
import * as RDialog from '@radix-ui/react-dialog';
import { useRef, type ReactNode } from 'react';
import { Button } from './Button';
import { CloseIcon } from './icons';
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

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  variant = 'sheet',
  initialFocus,
}: DialogProps) {
  // Trigger 없이 제어형으로 쓰면 Radix가 돌려줄 곳을 모른다 → 열릴 때 포커스가 있던 요소로 돌려준다
  const returnTo = useRef<HTMLElement | null>(null);
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className={styles.overlay} />
        <RDialog.Content
          className={styles.content}
          data-variant={variant}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => {
            returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            if (initialFocus?.current) {
              e.preventDefault();
              initialFocus.current.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            if (returnTo.current?.isConnected) {
              e.preventDefault();
              returnTo.current.focus();
            }
          }}
        >
          <div className={styles.head}>
            <RDialog.Title className={styles.title}>{title}</RDialog.Title>
            <RDialog.Close asChild>
              <Button variant="ghost" icon={<CloseIcon />} aria-label="닫기" />
            </RDialog.Close>
          </div>
          {description ? <RDialog.Description className={styles.description}>{description}</RDialog.Description> : null}
          <div className={styles.body}>{children}</div>
          {footer ? <div className={styles.footer}>{footer}</div> : null}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
