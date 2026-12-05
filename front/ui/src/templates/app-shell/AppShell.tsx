import type { ReactNode } from 'react';
import { SidebarInset, SidebarProvider } from '../../shadcn/sidebar';
import styles from './AppShell.module.css';
import { MobileTabBar } from './MobileTabBar';
import { AppSidebar, type AppSidebarProps } from './AppSidebar';
import { Topbar, type TopbarProps } from './Topbar';

export type AppShellProps = Pick<AppSidebarProps, 'items' | 'role' | 'activeHref' | 'renderLink' | 'brand' | 'footer'> &
  TopbarProps & { children: ReactNode };

export function AppShell({ items, role, activeHref, renderLink, brand, footer, children, ...topbar }: AppShellProps) {
  return (
    <SidebarProvider>
      <AppSidebar
        items={items}
        role={role}
        activeHref={activeHref}
        renderLink={renderLink}
        brand={brand}
        footer={footer}
      />
      <SidebarInset>
        <Topbar {...topbar} />
        {/* SidebarInset 이 이미 main 이다 — 보이는 main 은 하나만 */}
        <div className={styles.content}>{children}</div>
      </SidebarInset>
      <MobileTabBar items={items} role={role} activeHref={activeHref} renderLink={renderLink} />
    </SidebarProvider>
  );
}
