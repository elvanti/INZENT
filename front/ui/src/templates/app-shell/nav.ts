import type { ComponentType, ReactNode } from 'react';
import { CalendarDays, MessageSquareText, TrendingUp } from 'lucide-react';
import {
  BuildingHospitalIcon,
  BuildingIcon,
  BuildingStoreIcon,
  CalculatorIcon,
  CreditCardIcon,
  FileTextIcon,
  HeartIcon,
  HomeIcon,
  PercentageIcon,
  PillIcon,
  ShieldIcon,
  SitemapIcon,
  StethoscopeIcon,
  TicketIcon,
  UserIcon,
} from './nav-icons';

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
  // 상담 기록·일정·실적은 시안대로 메뉴에 따로 둔다(2026-12-22 사용자 결정). 화면은 내 페이지(/my)의 탭 그대로다.
  // 프로필·명함 탭은 오른쪽 위 프로필 메뉴에서 연다. 시안 아이콘이 없어 lucide 아이콘을 둔다(선 굵기는 CSS 에서 맞춘다)
  { key: 'consultations', label: '상담 기록', href: '/my?tab=consultations', icon: MessageSquareText, group: 'work' },
  { key: 'schedule', label: '일정', href: '/my?tab=schedule', icon: CalendarDays, group: 'work' },
  { key: 'performance', label: '실적, 유지율', href: '/my?tab=performance', icon: TrendingUp, group: 'work' },
  // 보장분석·고지의무 판정·증권 바인더는 메뉴에 두지 않는다(2026-12-11 사용자 결정). 고객 상세 탭에서 한다
  { key: 'calc', label: '실손 계산기', href: '/calculator', icon: CalculatorIcon, group: 'tools' },
  { key: 'interest', label: '단리 계산기', href: '/tools/interest', icon: PercentageIcon, group: 'tools' },
  { key: 'disease', label: '질병코드 검색', href: '/tools/disease', icon: StethoscopeIcon, group: 'tools' },
  { key: 'drug', label: '약 검색', href: '/tools/drug', icon: PillIcon, group: 'tools' },
  { key: 'hospital', label: '병원 찾기', href: '/tools/hospital', icon: BuildingHospitalIcon, group: 'tools' },
  { key: 'pharmacy', label: '약국 찾기', href: '/tools/pharmacy', icon: BuildingStoreIcon, group: 'tools' },
  { key: 'caregiver', label: '간병인 찾기', href: '/tools/caregiver', icon: HeartIcon, group: 'tools' },
  { key: 'insurers', label: '보험사 목록', href: '/insurers', icon: BuildingIcon, group: 'tools' },
  // 조직도·팀·조직 코드는 구성원 모두가 본다(구성원 관리 탭은 화면에서 역할로 가린다)
  {
    key: 'org',
    label: '조직',
    href: '/org',
    icon: SitemapIcon,
    group: 'admin',
    roles: ['owner', 'admin', 'team_lead', 'planner', 'assistant'],
  },
  {
    key: 'billing',
    label: '구독 결제',
    href: '/billing',
    icon: CreditCardIcon,
    group: 'admin',
    roles: ['owner', 'admin'],
  },
  // 쿠폰 개인 구매(2026-12-12): 구독과 별개. 쿠폰을 가질 수 있는 역할 모두
  {
    key: 'coupons',
    label: '쿠폰 구매',
    href: '/coupons',
    icon: TicketIcon,
    group: 'admin',
    roles: ['owner', 'admin', 'team_lead', 'planner'],
  },
  { key: 'security', label: '보안', href: '/security', icon: ShieldIcon, group: 'admin' },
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
