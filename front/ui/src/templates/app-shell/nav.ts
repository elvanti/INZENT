import type { ReactNode } from 'react';
import {
  Building2,
  CalendarDays,
  Calculator,
  CreditCard,
  FileText,
  HeartHandshake,
  Home,
  Hospital,
  Landmark,
  MessagesSquare,
  Percent,
  Pill,
  PillBottle,
  ShieldCheck,
  Stethoscope,
  Ticket,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type NavGroup = 'work' | 'tools' | 'admin';

export const NAV_GROUP_LABEL: Record<NavGroup, string> = { work: '업무', tools: '도구', admin: '관리' };
export const NAV_GROUP_ORDER: NavGroup[] = ['work', 'tools', 'admin'];

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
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
  { key: 'home', label: '홈', href: '/', icon: Home, group: 'work' },
  { key: 'customers', label: '고객', href: '/customers', icon: Users, group: 'work' },
  { key: 'claims', label: '청구', href: '/claims', icon: FileText, group: 'work' },
  { key: 'consultations', label: '상담 기록', href: '/consultations', icon: MessagesSquare, group: 'work' },
  { key: 'schedule', label: '일정', href: '/schedule', icon: CalendarDays, group: 'work' },
  { key: 'performance', label: '실적·유지율', href: '/performance', icon: TrendingUp, group: 'work' },
  // 보장분석·고지의무 판정·증권 바인더는 메뉴에 두지 않는다(2026-12-11 사용자 결정). 고객 상세 탭에서 한다
  { key: 'calc', label: '실손 계산기', href: '/calculator', icon: Calculator, group: 'tools' },
  { key: 'interest', label: '단리 계산기', href: '/tools/interest', icon: Percent, group: 'tools' },
  { key: 'disease', label: '질병코드 검색', href: '/tools/disease', icon: Stethoscope, group: 'tools' },
  { key: 'drug', label: '약 검색', href: '/tools/drug', icon: Pill, group: 'tools' },
  { key: 'hospital', label: '병원 찾기', href: '/tools/hospital', icon: Hospital, group: 'tools' },
  { key: 'pharmacy', label: '약국 찾기', href: '/tools/pharmacy', icon: PillBottle, group: 'tools' },
  { key: 'caregiver', label: '간병인 찾기', href: '/tools/caregiver', icon: HeartHandshake, group: 'tools' },
  { key: 'insurers', label: '보험사 목록', href: '/insurers', icon: Landmark, group: 'tools' },
  // 조직도·팀·조직 코드는 구성원 모두가 본다(구성원 관리 탭은 화면에서 역할로 가린다)
  {
    key: 'org',
    label: '조직',
    href: '/org',
    icon: Building2,
    group: 'admin',
    roles: ['owner', 'admin', 'team_lead', 'planner', 'assistant'],
  },
  { key: 'billing', label: '구독 결제', href: '/billing', icon: CreditCard, group: 'admin', roles: ['owner', 'admin'] },
  // 쿠폰 개인 구매(2026-12-12): 구독과 별개. 쿠폰을 가질 수 있는 역할 모두
  {
    key: 'coupons',
    label: '쿠폰 구매',
    href: '/coupons',
    icon: Ticket,
    group: 'admin',
    roles: ['owner', 'admin', 'team_lead', 'planner'],
  },
  { key: 'security', label: '보안', href: '/security', icon: ShieldCheck, group: 'admin' },
];

/** 현재 경로가 항목 href 와 같거나 그 하위면 활성 */
export function isActiveHref(href: string, current: string) {
  return href === '/' ? current === '/' : current === href || current.startsWith(`${href}/`);
}

export function visibleNavItems(items: readonly NavItem[], role: string): NavItem[] {
  return items.filter((i) => !i.roles || i.roles.includes(role));
}
