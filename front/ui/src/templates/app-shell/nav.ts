import type { ComponentType, ReactNode, SVGProps } from 'react';
import {
  BuildingHospitalIcon,
  BuildingIcon,
  BuildingStoreIcon,
  CalculatorIcon,
  CalendarIcon,
  CreditCardIcon,
  FileTextIcon,
  HeartIcon,
  HomeIcon,
  MessageIcon,
  PercentageIcon,
  PillIcon,
  SettingsIcon,
  ShieldIcon,
  SitemapIcon,
  StethoscopeIcon,
  TicketIcon,
  ToolsIcon,
  TrendingUpIcon,
  UserIcon,
} from './nav-icons';

/** work = 위쪽 바로 가는 메뉴, tools·admin = 구분선 아래 하위 목록을 여닫는 묶음 */
export type NavGroup = 'work' | 'tools' | 'admin';

export type NavIcon = ComponentType<SVGProps<SVGSVGElement>>;

/** 묶음(도구·관리) 안의 하위 메뉴 */
export type NavLeaf = {
  key: string;
  label: string;
  href: string;
  /** 접힌 사이드바의 펼침 메뉴에서 이름 앞에 보이는 아이콘 */
  icon: NavIcon;
  /** 지정하면 이 역할에게만 보인다. 없으면 모두에게 보인다. */
  roles?: readonly string[];
};

export type NavItem = {
  key: string;
  label: string;
  /** 묶음은 하위 메뉴가 없는 사람에게 보일 허브 주소(휴대폰 탭·예전 링크용) */
  href: string;
  icon: NavIcon;
  group: NavGroup;
  /** 지정하면 이 역할에게만 보인다. 없으면 모두에게 보인다. */
  roles?: readonly string[];
  /** 있으면 링크 대신 하위 목록을 여닫는 묶음으로 그린다 */
  children?: readonly NavLeaf[];
  /** 하위 메뉴 밖이어도 이 경로 아래면 묶음을 켠다(예: 도구 허브 /tools) */
  matchPaths?: readonly string[];
};

/** 링크 렌더러: 라우터 종속 없이 호스트가 <a>/<Link>를 만든다. 받은 props 를 그대로 요소에 펼쳐야 한다. */
export type RenderLink = (props: {
  href: string;
  children: ReactNode;
  className?: string;
  'aria-current'?: 'page';
}) => ReactNode;

// Figma INZENT GNB(시안 08) 구성(2026-12-26 사용자 결정: 이 시안을 기준으로 한다).
// 상담 기록·일정·실적은 다시 왼쪽 메뉴에 두고, 조직은 관리 묶음으로 옮긴다(프로필 메뉴에는 프로필·명함·조직 바꾸기·로그아웃만)
export const navItems: NavItem[] = [
  { key: 'home', label: '홈', href: '/', icon: HomeIcon, group: 'work' },
  { key: 'customers', label: '고객', href: '/customers', icon: UserIcon, group: 'work' },
  { key: 'claims', label: '청구서', href: '/claims', icon: FileTextIcon, group: 'work' },
  { key: 'consultations', label: '상담 기록', href: '/my?tab=consultations', icon: MessageIcon, group: 'work' },
  { key: 'schedule', label: '일정', href: '/my?tab=schedule', icon: CalendarIcon, group: 'work' },
  { key: 'performance', label: '실적·유지율', href: '/my?tab=performance', icon: TrendingUpIcon, group: 'work' },
  {
    key: 'tools',
    label: '도구',
    href: '/tools',
    icon: ToolsIcon,
    group: 'tools',
    matchPaths: ['/tools'],
    children: [
      { key: 'indemnity', label: '실손 계산기', href: '/tools/indemnity', icon: CalculatorIcon },
      { key: 'interest', label: '단리 계산기', href: '/tools/interest', icon: PercentageIcon },
      { key: 'disease', label: '질병코드 검색', href: '/tools/disease', icon: StethoscopeIcon },
      { key: 'drug', label: '약 검색', href: '/tools/drug', icon: PillIcon },
      { key: 'hospital', label: '병원 찾기', href: '/tools/hospital', icon: BuildingHospitalIcon },
      { key: 'pharmacy', label: '약국 찾기', href: '/tools/pharmacy', icon: BuildingStoreIcon },
      { key: 'caregiver', label: '간병인 찾기', href: '/tools/caregiver', icon: HeartIcon },
      { key: 'insurers', label: '보험사 목록', href: '/insurers', icon: BuildingIcon },
    ],
  },
  {
    key: 'manage',
    label: '관리',
    href: '/manage',
    icon: SettingsIcon,
    group: 'admin',
    matchPaths: ['/manage'],
    children: [
      // 소속 조직이 정해진 사람에게만(예전 프로필 메뉴의 조직 항목과 같다)
      {
        key: 'organization',
        label: '조직',
        href: '/organization',
        icon: SitemapIcon,
        roles: ['owner', 'admin', 'team_lead', 'planner', 'assistant'],
      },
      // 역할 제한은 관리 허브(/manage)와 같다
      { key: 'billing', label: '구독 결제', href: '/billing', icon: CreditCardIcon, roles: ['owner', 'admin'] },
      {
        key: 'coupons',
        label: '쿠폰 구매',
        href: '/coupons',
        icon: TicketIcon,
        roles: ['owner', 'admin', 'team_lead', 'planner'],
      },
      { key: 'security', label: '보안', href: '/security', icon: ShieldIcon },
    ],
  },
];

/** 현재 경로가 항목 href 와 같거나 그 하위면 활성 */
/** current 는 경로(쿼리가 있는 메뉴를 쓰면 쿼리까지). 쿼리가 있는 메뉴는 똑같을 때만 켠다 */
export function isActiveHref(href: string, current: string) {
  if (href.includes('?')) return current === href;
  const path = current.split('?')[0]!;
  return href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
}

const allowed = (roles: readonly string[] | undefined, role: string) => !roles || roles.includes(role);

/** 역할로 거른 메뉴. 묶음은 하위 메뉴도 거르고, 남은 하위 메뉴가 없으면 묶음째 뺀다 */
export function visibleNavItems(items: readonly NavItem[], role: string): NavItem[] {
  return items.flatMap((i) => {
    if (!allowed(i.roles, role)) return [];
    if (!i.children) return [i];
    const children = i.children.filter((c) => allowed(c.roles, role));
    return children.length > 0 ? [{ ...i, children }] : [];
  });
}

/** 묶음 안의 하위 메뉴나 묶음 경로(matchPaths)가 지금 화면이면 켠다 */
export function isActiveGroup(item: NavItem, current: string) {
  return (
    (item.children ?? []).some((c) => isActiveHref(c.href, current)) ||
    (item.matchPaths ?? []).some((p) => isActiveHref(p, current))
  );
}
