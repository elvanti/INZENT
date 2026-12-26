import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Avatar } from '../../atoms/avatar';
import { Dialog } from '../../molecules/dialog';
import focus from '../../styles/focus.module.css';
import styles from './AppSidebar.module.css';
import { isActiveGroup, isActiveHref, visibleNavItems, type NavItem, type RenderLink } from './nav';
import { NavChevronDownIcon, NavChevronUpIcon, SidebarCollapseIcon, SidebarExpandIcon } from './nav-icons';
import { ProfileMenu, type ProfileProps } from './ProfileMenu';
import { useShell } from './shell-state';
import { useDismiss } from './use-dismiss';

export type AppSidebarProps = {
  items: readonly NavItem[];
  role: string;
  /** 현재 경로(쿼리가 있는 메뉴를 쓰면 쿼리까지). 항목 href 와 같거나 그 하위면 활성. */
  activeHref: string;
  renderLink: RenderLink;
};

/** 왼쪽 GNB(Figma INZENT 시안 08): 파란 바탕, 펼침 232·접힘 88. 휴대폰은 메뉴 시트 */
export function AppSidebar({ profile, ...props }: AppSidebarProps & { profile?: ProfileProps }) {
  const { isMobile, open, toggle, openMobile, setOpenMobile } = useShell();
  // 메뉴 시트에서 다른 화면으로 가면 시트를 닫는다
  useEffect(() => setOpenMobile(false), [props.activeHref, setOpenMobile]);
  if (isMobile) {
    return (
      <Dialog open={openMobile} onOpenChange={setOpenMobile} title="메뉴">
        <div className={styles.sheet}>
          <NavList {...props} collapsed={false} />
        </div>
      </Dialog>
    );
  }
  const collapsed = !open;
  const toggleButton = (
    <button
      type="button"
      className={`${styles.toggle} ${focus.ring}`}
      aria-label="사이드바 접기/펼치기"
      aria-expanded={open}
      onClick={toggle}
    >
      {collapsed ? <SidebarExpandIcon /> : <SidebarCollapseIcon />}
    </button>
  );
  return (
    <aside className={styles.sidebar} data-collapsed={collapsed || undefined}>
      <div className={styles.header}>
        <span className={styles.brand} role="img" aria-label="YUZU">
          <span className={styles.logoMark} aria-hidden="true">
            y
          </span>
          {collapsed ? null : (
            <span className={styles.wordmark} aria-hidden="true">
              yuzu.
            </span>
          )}
        </span>
        {collapsed ? null : toggleButton}
      </div>
      <NavList {...props} collapsed={collapsed} />
      <div className={styles.spacer} />
      {collapsed ? <div className={styles.bottomToggle}>{toggleButton}</div> : null}
      {profile ? <SidebarProfile {...profile} collapsed={collapsed} /> : null}
    </aside>
  );
}

function SidebarProfile({ userName, orgName, logoutSlot, collapsed }: ProfileProps & { collapsed: boolean }) {
  // 바깥 여백은 감싸는 칸에 둔다(메뉴가 단추 왼쪽 끝에 맞춰 열리게)
  return (
    <div className={styles.profile}>
      <ProfileMenu
        userName={userName}
        orgName={orgName}
        placement="up"
        buttonClassName={styles.profileButton}
        trigger={
          <>
            <Avatar name={userName} className={styles.avatar} />
            {collapsed ? null : (
              <span className={styles.who}>
                <span className={styles.name}>{userName}</span>
                {orgName ? <span className={styles.org}>{orgName}</span> : null}
              </span>
            )}
          </>
        }
      >
        {logoutSlot}
      </ProfileMenu>
    </div>
  );
}

function NavList({ items, role, activeHref, renderLink, collapsed }: AppSidebarProps & { collapsed: boolean }) {
  const visible = visibleNavItems(items, role);
  const leaves = visible.filter((i) => !i.children);
  const groups = visible.filter((i) => i.children);
  const activeGroup = groups.find((g) => isActiveGroup(g, activeHref))?.key ?? null;
  // 펼친 상태는 하위 목록(한 번에 하나), 접힌 상태는 오른쪽 펼침 메뉴. 지금 화면이 든 묶음은 처음부터 펼쳐 둔다
  const [accordion, setAccordion] = useState<string | null>(activeGroup);
  const [flyout, setFlyout] = useState<string | null>(null);
  // 화면을 옮기거나 접고 펼치면 펼침 메뉴는 닫고, 하위 목록은 지금 화면이 든 묶음으로 맞춘다
  useEffect(() => {
    setFlyout(null);
    if (activeGroup) setAccordion(activeGroup);
  }, [activeHref, activeGroup, collapsed]);

  return (
    <nav aria-label="주 메뉴" className={styles.nav}>
      <ul className={styles.list}>
        {leaves.map((item) => {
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
      {groups.length > 0 ? <hr className={styles.divider} /> : null}
      <ul className={styles.list}>
        {groups.map((g) => (
          <NavGroupEntry
            key={g.key}
            item={g}
            activeHref={activeHref}
            renderLink={renderLink}
            collapsed={collapsed}
            open={collapsed ? flyout === g.key : accordion === g.key}
            onOpenChange={(next) => {
              const value = next ? g.key : null;
              if (collapsed) setFlyout(value);
              else setAccordion(value);
            }}
          />
        ))}
      </ul>
    </nav>
  );
}

function NavGroupEntry({
  item,
  activeHref,
  renderLink,
  collapsed,
  open,
  onOpenChange,
}: {
  item: NavItem;
  activeHref: string;
  renderLink: RenderLink;
  collapsed: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLLIElement>(null);
  const children = item.children ?? [];
  const Icon = item.icon;
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  // 접힌 상태의 펼침 메뉴만 바깥 누르기·Esc 로 닫는다(펼친 상태의 하위 목록은 그대로 둔다)
  useDismiss(collapsed && open, close, rootRef);

  return (
    <li ref={rootRef} className={styles.entry} data-tip={collapsed && !open ? item.label : undefined}>
      <button
        type="button"
        className={`${styles.item} ${styles.groupButton} ${focus.ring}`}
        aria-expanded={open}
        aria-controls={id}
        data-active={isActiveGroup(item, activeHref) || undefined}
        onClick={() => onOpenChange(!open)}
      >
        <Icon aria-hidden />
        <span className={collapsed ? styles.srOnly : styles.label}>{item.label}</span>
        {collapsed ? null : (
          <>
            <span className={styles.count} aria-hidden="true">
              {children.length}
            </span>
            {open ? <NavChevronUpIcon className={styles.chevron} /> : <NavChevronDownIcon className={styles.chevron} />}
          </>
        )}
      </button>
      {open && !collapsed ? (
        <ul id={id} className={styles.subList} aria-label={item.label}>
          {children.map((c) => (
            <li key={c.key}>
              {renderLink({
                href: c.href,
                className: `${styles.subItem} ${focus.ring}`,
                'aria-current': isActiveHref(c.href, activeHref) ? 'page' : undefined,
                children: c.label,
              })}
            </li>
          ))}
        </ul>
      ) : null}
      {open && collapsed ? (
        <div id={id} className={styles.flyout}>
          <p className={styles.flyoutTitle}>{item.label}</p>
          <ul className={styles.flyoutList} aria-label={item.label}>
            {children.map((c) => {
              const ChildIcon = c.icon;
              return (
                <li key={c.key}>
                  {renderLink({
                    href: c.href,
                    className: `${styles.flyoutItem} ${focus.ring}`,
                    'aria-current': isActiveHref(c.href, activeHref) ? 'page' : undefined,
                    children: (
                      <>
                        <ChildIcon aria-hidden />
                        <span>{c.label}</span>
                      </>
                    ),
                  })}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </li>
  );
}
