import { Fragment } from 'react';
import { useSidebar } from '../../shadcn/sidebar';
import { isActiveHref, visibleNavItems, type NavItem, type RenderLink } from './nav';
import styles from './AppShell.module.css';

/** 휴대폰 하단 탭: 업무 앞 세 메뉴 + 나머지는 '더보기'(사이드 시트) */
const TAB_KEYS = ['home', 'customers', 'claims'];

export function MobileTabBar({
  items,
  role,
  activeHref,
  renderLink,
}: {
  items: readonly NavItem[];
  role: string;
  activeHref: string;
  renderLink: RenderLink;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  if (!isMobile) return null;
  const tabs = visibleNavItems(items, role).filter((i) => TAB_KEYS.includes(i.key));
  return (
    <nav aria-label="하단 메뉴" className={styles.tabBar}>
      {tabs.map((t) => {
        const active = isActiveHref(t.href, activeHref);
        return (
          <Fragment key={t.key}>
            {renderLink({
              href: t.href,
              className: styles.tab,
              'aria-current': active ? 'page' : undefined,
              children: t.label,
            })}
          </Fragment>
        );
      })}
      <button type="button" className={styles.tab} onClick={() => setOpenMobile(true)}>
        더보기
      </button>
    </nav>
  );
}
