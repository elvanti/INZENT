import type { ReactNode } from 'react';
import styles from './AppShell.module.css';
import { MobileTabBar } from './MobileTabBar';
import { AppSidebar, type AppSidebarProps } from './AppSidebar';
import type { ProfileProps } from './ProfileMenu';
import { ShellProvider } from './shell-state';
import { Topbar } from './Topbar';

export type AppShellProps = AppSidebarProps & ProfileProps & { children: ReactNode };

/** 화면 뼈대(Figma INZENT 홈-08): 파란 바탕에 왼쪽 GNB + 흰 둥근 본문 판. 휴대폰은 맨 위 줄 + 하단 탭 */
export function AppShell({ items, role, activeHref, renderLink, children, ...profile }: AppShellProps) {
  return (
    <ShellProvider>
      <div className={styles.shell}>
        <Topbar {...profile} />
        <div className={styles.body}>
          <AppSidebar items={items} role={role} activeHref={activeHref} renderLink={renderLink} profile={profile} />
          <main className={styles.main}>
            <div className={styles.panel}>
              <div className={styles.content}>{children}</div>
            </div>
          </main>
        </div>
        <MobileTabBar items={items} role={role} activeHref={activeHref} renderLink={renderLink} />
      </div>
    </ShellProvider>
  );
}
