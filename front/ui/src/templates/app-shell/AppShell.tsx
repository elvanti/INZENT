import type { ReactNode } from 'react';
import styles from './AppShell.module.css';
import { MobileTabBar } from './MobileTabBar';
import { AppSidebar, type AppSidebarProps } from './AppSidebar';
import { ShellProvider } from './shell-state';
import { Topbar, type TopbarProps } from './Topbar';

export type AppShellProps = AppSidebarProps & TopbarProps & { children: ReactNode };

/** 화면 뼈대(Figma B01): 맨 위 한 줄(로고·프로필) 아래에 왼쪽 메뉴 + 본문 */
export function AppShell({ items, role, activeHref, renderLink, children, ...topbar }: AppShellProps) {
  return (
    <ShellProvider>
      <div className={styles.shell}>
        <Topbar {...topbar} />
        <div className={styles.body}>
          <AppSidebar items={items} role={role} activeHref={activeHref} renderLink={renderLink} />
          <main className={styles.main}>
            <div className={styles.content}>{children}</div>
          </main>
        </div>
        <MobileTabBar items={items} role={role} activeHref={activeHref} renderLink={renderLink} />
      </div>
    </ShellProvider>
  );
}
