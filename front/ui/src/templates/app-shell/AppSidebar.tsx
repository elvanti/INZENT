import type { ReactNode } from 'react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '../../shadcn/sidebar';
import { NAV_GROUP_LABEL, NAV_GROUP_ORDER, visibleNavItems, type NavItem, type RenderLink } from './nav';

export type AppSidebarProps = {
  items: readonly NavItem[];
  role: string;
  /** 현재 경로. 항목 href 와 같거나 그 하위면 활성. */
  activeHref: string;
  renderLink: RenderLink;
  brand?: ReactNode;
  footer?: ReactNode;
};

function isActive(href: string, current: string) {
  return href === '/' ? current === '/' : current === href || current.startsWith(`${href}/`);
}

export function AppSidebar({ items, role, activeHref, renderLink, brand, footer }: AppSidebarProps) {
  const visible = visibleNavItems(items, role);
  return (
    <Sidebar collapsible="icon">
      {brand ? <SidebarHeader>{brand}</SidebarHeader> : null}
      <SidebarContent>
        {NAV_GROUP_ORDER.map((group) => {
          const groupItems = visible.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          return (
            <SidebarGroup key={group}>
              <SidebarGroupLabel>{NAV_GROUP_LABEL[group]}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {groupItems.map((item) => {
                    const active = isActive(item.href, activeHref);
                    const Icon = item.icon;
                    return (
                      <SidebarMenuItem key={item.key}>
                        <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                          {renderLink({
                            href: item.href,
                            'aria-current': active ? 'page' : undefined,
                            children: (
                              <>
                                <Icon aria-hidden="true" />
                                <span>{item.label}</span>
                              </>
                            ),
                          })}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      {footer ? <SidebarFooter>{footer}</SidebarFooter> : null}
      <SidebarRail />
    </Sidebar>
  );
}
