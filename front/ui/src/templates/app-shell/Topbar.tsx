import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import { ChevronDownIcon } from '../../atoms/icons';
import { Avatar } from '../../atoms/avatar';
import focus from '../../styles/focus.module.css';
import { useShell } from './shell-state';
import styles from './Topbar.module.css';

export type TopbarProps = {
  userName: string;
  orgName?: string;
  /** 프로필을 누르면 열리는 메뉴 안의 버튼(조직 바꾸기·로그아웃 등) */
  logoutSlot?: ReactNode;
};

/** 화면 맨 위 한 줄(Figma organisms/top-bar-full): 로고 · 프로필(누르면 메뉴) */
export function Topbar({ userName, orgName, logoutSlot }: TopbarProps) {
  const { isMobile, open, setOpenMobile } = useShell();
  const collapsed = !isMobile && !open;
  return (
    <header className={styles.bar}>
      {isMobile ? (
        <button
          type="button"
          className={`${styles.iconButton} ${focus.ring}`}
          aria-label="메뉴 열기"
          onClick={() => setOpenMobile(true)}
        >
          <Menu aria-hidden="true" />
        </button>
      ) : null}
      <div className={styles.logo} data-collapsed={collapsed || undefined}>
        {collapsed ? (
          <span className={styles.logoMark} aria-label="INZENT" role="img">
            IZ
          </span>
        ) : (
          <span className={styles.wordmark}>INZENT</span>
        )}
      </div>
      <div className={styles.spacer} />
      <ProfileMenu userName={userName} orgName={orgName}>
        {logoutSlot}
      </ProfileMenu>
    </header>
  );
}

function ProfileMenu({ userName, orgName, children }: { userName: string; orgName?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  // 바깥 누르기·Esc 로 닫는다(Radix Popover 대신: 위치 계산이 필요 없는 오른쪽 위 고정 메뉴라 직접 둔다)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={styles.profile} data-slot="topbar-user">
      <button
        type="button"
        className={`${styles.profileButton} ${focus.ring}`}
        aria-label={`${userName}${orgName ? `, ${orgName}` : ''} 계정 메뉴`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        <Avatar name={userName} />
        <span className={styles.who}>
          <span className={styles.name}>{userName}</span>
          {orgName ? <span className={styles.org}>{orgName}</span> : null}
        </span>
        <ChevronDownIcon className={styles.chevron} />
      </button>
      {/* 메뉴 안 버튼·링크를 누르면 닫는다(화면을 옮겨도 열린 채 남지 않게) */}
      <div
        id={menuId}
        className={styles.menu}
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
