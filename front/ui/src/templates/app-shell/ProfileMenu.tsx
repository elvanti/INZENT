import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import focus from '../../styles/focus.module.css';
import styles from './ProfileMenu.module.css';
import { useDismiss } from './use-dismiss';

export type ProfileProps = {
  userName: string;
  /** 소속(조직 · 역할). 이름 밑에 보이고(지금 어느 조직에서 일하는지) 접근 이름에도 붙인다 */
  orgName?: string;
  /** 프로필을 누르면 열리는 메뉴 안의 버튼(조직 바꾸기·로그아웃 등) */
  logoutSlot?: ReactNode;
};

/** 프로필 단추 + 누르면 열리는 메뉴. 사이드바 아래(위로 열림)와 휴대폰 맨 위 줄(아래로 열림)이 같이 쓴다 */
export function ProfileMenu({
  userName,
  orgName,
  placement,
  className,
  buttonClassName,
  trigger,
  children,
}: {
  userName: string;
  orgName?: string;
  placement: 'up' | 'down';
  className?: string;
  buttonClassName?: string;
  trigger: ReactNode;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef);

  return (
    <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(' ')} data-slot="topbar-user">
      <button
        type="button"
        className={[buttonClassName, focus.ring].filter(Boolean).join(' ')}
        aria-label={`${userName}${orgName ? `, ${orgName}` : ''} 계정 메뉴`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger}
      </button>
      {/* 메뉴 안 버튼·링크를 누르면 닫는다(화면을 옮겨도 열린 채 남지 않게) */}
      <div
        id={menuId}
        className={styles.menu}
        data-placement={placement}
        hidden={!open}
        onClick={(e) => {
          if ((e.target as Element).closest('button, a')) setOpen(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
