// 앱 헤더(DESIGN_SPEC 5-2, 5-3 안 A: 360px에서 2단 — 1행 brand+actions, 2행 균등 분할 내비. 768px 이상은 한 줄).
// 라우터에 의존하지 않는다: 링크는 renderLink로 주입하고, 활성 여부는 isActive로 받는다.
import { forwardRef, type ReactNode } from 'react';
import styles from './AppHeader.module.css';

export interface AppHeaderItem {
  to: string;
  label: string;
  end?: boolean;
}
export interface AppHeaderLinkProps {
  className: string;
  'data-state': 'active' | 'inactive';
  'aria-current': 'page' | undefined;
  children: ReactNode;
}
export interface AppHeaderProps {
  brand: ReactNode;
  items: AppHeaderItem[];
  isActive: (item: AppHeaderItem) => boolean;
  renderLink: (item: AppHeaderItem, props: AppHeaderLinkProps) => ReactNode;
  actions?: ReactNode;
}

export const AppHeader = forwardRef<HTMLElement, AppHeaderProps>(function AppHeader(
  { brand, items, isActive, renderLink, actions },
  ref,
) {
  return (
    <header ref={ref} className={styles.root}>
      {/* DOM 순서 = Tab 순서: brand → 내비 → actions. 360px 2단 배치는 CSS grid 영역으로만 바꾼다 */}
      <span className={styles.brand}>{brand}</span>
      <nav aria-label="주 메뉴" className={styles.nav}>
        {items.map((item) => {
          const active = isActive(item);
          return (
            <span key={item.to} className={styles.slot}>
              {renderLink(item, {
                className: styles.link!,
                'data-state': active ? 'active' : 'inactive',
                'aria-current': active ? 'page' : undefined,
                children: item.label,
              })}
            </span>
          );
        })}
      </nav>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
});
