import { Link } from 'react-router';
import { Badge, ChevronRightIcon, PageHeader } from '@inzent/ui';
import { selectActiveMembership } from '../state/sessionSlice';
import { useAppSelector } from '../state/store';
import styles from './HubPage.module.css';

type ManageCard = {
  to: string;
  title: string;
  desc: string;
  badge?: string;
  roles?: readonly string[];
};

const ITEMS: readonly ManageCard[] = [
  {
    to: '/security',
    title: '보안',
    desc: '2단계 인증(TOTP), 기기 암호 키, 분실 선언, 소셜 로그인 연동을 관리합니다.',
  },
  {
    to: '/coupons',
    title: '쿠폰 구매',
    desc: '고객 인증 링크 쿠폰을 구매하고 구매 내역을 확인합니다.',
    roles: ['owner', 'admin', 'team_lead', 'planner'],
  },
  {
    to: '/billing',
    title: '구독 결제',
    desc: '조직 요금제를 선택하고 청구 내역을 확인합니다.',
    badge: '예시 화면',
    roles: ['owner', 'admin'],
  },
];

/** 관리 허브(/manage): 조직(프로필 메뉴)을 제외한 보안·쿠폰 구매·구독 결제를 한곳에 모은다 */
export function ManageHubPage() {
  const role = useAppSelector(selectActiveMembership)?.role ?? '';
  const visible = ITEMS.filter((i) => !i.roles || i.roles.includes(role));
  return (
    <>
      <PageHeader title="관리" description="보안, 쿠폰, 구독 결제 설정을 한곳에서 관리합니다." />
      <ul className={styles.grid} aria-label="관리 목록">
        {visible.map((item) => (
          <li key={item.to}>
            <Link to={item.to} className={styles.card}>
              <span className={styles.body}>
                <span className={styles.head}>
                  <span className={styles.title}>{item.title}</span>
                  {item.badge ? <Badge tone="neutral">{item.badge}</Badge> : null}
                </span>
                <span className={styles.desc}>{item.desc}</span>
              </span>
              <ChevronRightIcon aria-hidden="true" className={styles.chevron} />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
