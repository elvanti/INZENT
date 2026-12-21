import { Fragment, useEffect } from 'react';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Dialog } from '../../molecules/dialog';
import focus from '../../styles/focus.module.css';
import styles from './AppSidebar.module.css';
import { NAV_GROUP_LABEL, NAV_GROUP_ORDER, isActiveHref, visibleNavItems, type NavItem, type RenderLink } from './nav';
import { useShell } from './shell-state';

export type AppSidebarProps = {
  items: readonly NavItem[];
  role: string;
  /** 현재 경로. 항목 href 와 같거나 그 하위면 활성. */
  activeHref: string;
  renderLink: RenderLink;
};

/** 왼쪽 메뉴(Figma molecules/nav-item 쌓기). 넓은 화면은 펼침(240)·접힘(72), 휴대폰은 메뉴 시트 */
export function AppSidebar(props: AppSidebarProps) {
  const { isMobile, open, toggle, openMobile, setOpenMobile } = useShell();
  // 메뉴 시트에서 다른 화면으로 가면 시트를 닫는다
  useEffect(() => setOpenMobile(false), [props.activeHref, setOpenMobile]);
  if (isMobile) {
    return (
      <Dialog open={openMobile} onOpenChange={setOpenMobile} title="메뉴">
        <NavList {...props} collapsed={false} />
      </Dialog>
    );
  }
  const collapsed = !open;
  return (
    <aside className={styles.sidebar} data-collapsed={collapsed || undefined}>
      <NavList {...props} collapsed={collapsed} />
      <button
        type="button"
        className={`${styles.item} ${styles.toggle} ${focus.ring}`}
        aria-label="사이드바 접기/펼치기"
        aria-expanded={open}
        onClick={toggle}
      >
        {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
        {collapsed ? null : <span className={styles.label}>메뉴 접기</span>}
      </button>
    </aside>
  );
}

function NavList({ items, role, activeHref, renderLink, collapsed }: AppSidebarProps & { collapsed: boolean }) {
  const visible = visibleNavItems(items, role);
  const groups = NAV_GROUP_ORDER.map((g) => ({ g, list: visible.filter((i) => i.group === g) })).filter(
    (x) => x.list.length > 0,
  );
  return (
    <nav aria-label="주 메뉴" className={styles.nav}>
      {groups.map(({ g, list }, gi) => (
        <Fragment key={g}>
          {gi > 0 ? <hr className={styles.divider} /> : null}
          {collapsed ? null : <p className={styles.group}>{NAV_GROUP_LABEL[g]}</p>}
          <ul className={styles.list} aria-label={collapsed ? NAV_GROUP_LABEL[g] : undefined}>
            {list.map((item) => {
              const Icon = item.icon;
              const active = isActiveHref(item.href, activeHref);
              return (
                <li key={item.key} className={styles.entry} data-tip={collapsed ? item.label : undefined}>
                  {renderLink({
                    href: item.href,
                    className: `${styles.item} ${focus.ring}`,
                    'aria-current': active ? 'page' : undefined,
                    children: (
                      <>
                        <Icon aria-hidden />
                        <span className={collapsed ? styles.srOnly : styles.label}>{item.label}</span>
                      </>
                    ),
                  })}
                </li>
              );
            })}
          </ul>
        </Fragment>
      ))}
    </nav>
  );
}
