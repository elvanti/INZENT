import type { ReactNode } from 'react';
import { Menu, PanelLeft } from 'lucide-react';
import { useSidebar } from '../../shadcn/sidebar';
import focus from '../../styles/focus.module.css';
import styles from './Topbar.module.css';

export type TopbarProps = {
  userName: string;
  orgName?: string;
  /** 왼쪽 breadcrumb 자리 */
  breadcrumb?: ReactNode;
  /** 오른쪽 상태 배지 등 */
  status?: ReactNode;
  /** 로그아웃 버튼 등 */
  logoutSlot?: ReactNode;
};

export function Topbar({ userName, orgName, breadcrumb, status, logoutSlot }: TopbarProps) {
  const { isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  return (
    <header className={styles.bar}>
      <button
        type="button"
        className={`${styles.iconButton} ${focus.ring}`}
        aria-label={isMobile ? '메뉴 열기' : '사이드바 접기/펼치기'}
        onClick={() => (isMobile ? setOpenMobile(true) : toggleSidebar())}
      >
        {isMobile ? <Menu aria-hidden="true" /> : <PanelLeft aria-hidden="true" />}
      </button>
      <div className={styles.crumb}>{breadcrumb}</div>
      {status}
      <div className={styles.user} data-slot="topbar-user">
        <span className={styles.who}>
          <span className={styles.name}>{userName}</span>
          {orgName ? <span className={styles.org}>{orgName}</span> : null}
        </span>
        {logoutSlot}
      </div>
    </header>
  );
}
