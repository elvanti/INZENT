import { Link } from 'react-router';
import { Badge, ChevronRightIcon, PageHeader } from '@inzent/ui';
import styles from './HubPage.module.css';

type ToolCard = {
  to: string;
  title: string;
  desc: string;
  badge?: string;
};

const TOOLS: readonly ToolCard[] = [
  { to: '/tools/indemnity', title: '실손 계산기', desc: '세대별 실손 규칙으로 예상 보험금을 계산합니다.' },
  { to: '/tools/interest', title: '단리 계산기', desc: '예금·적금의 단리 이자와 세후 만기 금액을 계산합니다.' },
  { to: '/tools/disease', title: '질병코드 검색', desc: '병명이나 질병코드(KCD)로 상병을 찾습니다.' },
  { to: '/tools/drug', title: '약 검색', desc: '제품명으로 의약품 정보와 효능·주의사항을 찾습니다.' },
  { to: '/tools/hospital', title: '병원 찾기', desc: '지역·진료과목·내 주변으로 병원과 진료시간을 찾습니다.' },
  { to: '/tools/pharmacy', title: '약국 찾기', desc: '지역·내 주변으로 약국과 영업시간을 찾습니다.' },
  { to: '/tools/caregiver', title: '간병인 찾기', desc: '고객에게 맞는 간병인을 찾아 연결합니다.', badge: '준비 중' },
];

/** 도구 허브(/tools): 보험사 목록을 제외한 영업 도구를 한곳에서 골라 쓴다 */
export function ToolsHubPage() {
  return (
    <>
      <PageHeader title="도구" description="필요한 영업 도구를 선택해 바로 사용하세요." />
      <ul className={styles.grid} aria-label="도구 목록">
        {TOOLS.map((t) => (
          <li key={t.to}>
            <Link to={t.to} className={styles.card}>
              <span className={styles.body}>
                <span className={styles.head}>
                  <span className={styles.title}>{t.title}</span>
                  {t.badge ? <Badge tone="neutral">{t.badge}</Badge> : null}
                </span>
                <span className={styles.desc}>{t.desc}</span>
              </span>
              <ChevronRightIcon aria-hidden="true" className={styles.chevron} />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
