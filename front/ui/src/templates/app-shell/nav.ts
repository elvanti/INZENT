import type { ComponentType, ReactNode } from 'react';
import { BuildingIcon, CalculatorIcon, FileTextIcon, HomeIcon, ShieldIcon, UserIcon } from './nav-icons';

export type NavGroup = 'work' | 'tools' | 'admin';

export const NAV_GROUP_LABEL: Record<NavGroup, string> = { work: '업무', tools: '도구', admin: '관리' };
export const NAV_GROUP_ORDER: NavGroup[] = ['work', 'tools', 'admin'];

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: ComponentType<{ 'aria-hidden'?: boolean }>;
  group: NavGroup;
  /** 지정하면 이 역할에게만 보인다. 없으면 모두에게 보인다. */
  roles?: readonly string[];
};

/** 링크 렌더러: 라우터 종속 없이 호스트가 <a>/<Link>를 만든다. 받은 props 를 그대로 요소에 펼쳐야 한다. */
export type RenderLink = (props: {
  href: string;
  children: ReactNode;
  className?: string;
  'aria-current'?: 'page';
}) => ReactNode;

export const navItems: NavItem[] = [
  { key: 'home', label: '홈', href: '/', icon: HomeIcon, group: 'work' },
  { key: 'customers', label: '고객', href: '/customers', icon: UserIcon, group: 'work' },
  { key: 'claims', label: '청구', href: '/claims', icon: FileTextIcon, group: 'work' },
  // 상담 기록·일정·실적·프로필·조직은 오른쪽 위 개인 프로필 메뉴에서 연다(2026-12-22 사용자 결정)
  // 도구(보험사 목록 제외)는 /tools 허브 안에서 골라 쓰고, 관리(조직 제외)는 /manage 허브에 모은다
  { key: 'tools', label: '도구', href: '/tools', icon: CalculatorIcon, group: 'tools' },
  { key: 'insurers', label: '보험사 목록', href: '/insurers', icon: BuildingIcon, group: 'tools' },
  { key: 'manage', label: '관리', href: '/manage', icon: ShieldIcon, group: 'admin' },
];

/** 현재 경로가 항목 href 와 같거나 그 하위면 활성 */
/** current 는 경로(쿼리가 있는 메뉴를 쓰면 쿼리까지). 쿼리가 있는 메뉴는 똑같을 때만 켠다 */
export function isActiveHref(href: string, current: string) {
  if (href.includes('?')) return current === href;
  const path = current.split('?')[0]!;
  return href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
}

export function visibleNavItems(items: readonly NavItem[], role: string): NavItem[] {
  return items.filter((i) => !i.roles || i.roles.includes(role));
}
