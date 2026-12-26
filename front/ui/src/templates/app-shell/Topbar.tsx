import { Menu } from 'lucide-react';
import { ChevronDownIcon } from '../../atoms/icons';
import { Avatar } from '../../atoms/avatar';
import focus from '../../styles/focus.module.css';
import { ProfileMenu, type ProfileProps } from './ProfileMenu';
import { useShell } from './shell-state';
import styles from './Topbar.module.css';

export type TopbarProps = ProfileProps;

/** 휴대폰 맨 위 한 줄: 메뉴 · 로고 · 프로필(누르면 메뉴). 넓은 화면은 로고·프로필이 왼쪽 사이드바에 있어 그리지 않는다(Figma GNB 시안 08) */
export function Topbar({ userName, orgName, logoutSlot }: TopbarProps) {
  const { isMobile, setOpenMobile } = useShell();
  if (!isMobile) return null;
  return (
    <header className={styles.bar}>
      <button
        type="button"
        className={`${styles.iconButton} ${focus.ring}`}
        aria-label="메뉴 열기"
        onClick={() => setOpenMobile(true)}
      >
        <Menu aria-hidden="true" />
      </button>
      <span className={styles.wordmark}>yuzu.</span>
      <div className={styles.spacer} />
      <ProfileMenu
        userName={userName}
        orgName={orgName}
        placement="down"
        buttonClassName={styles.profileButton}
        trigger={
          <>
            <Avatar name={userName} />
            <span className={styles.who}>
              <span className={styles.name}>{userName}</span>
              {orgName ? <span className={styles.org}>{orgName}</span> : null}
            </span>
            <ChevronDownIcon className={styles.chevron} />
          </>
        }
      >
        {logoutSlot}
      </ProfileMenu>
    </header>
  );
}
