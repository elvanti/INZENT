import { useState } from 'react';
import { INSURERS, INSURER_CATEGORIES, INSURER_CATEGORY_LABELS, filterInsurers, type PortalTab } from '@inzent/shared';
import { EmptyState, InlineNotice, PageHeader, SearchIcon, ToggleBadgeGroup } from '@inzent/ui';
import listStyles from '@inzent/ui/styles/list.module.css';
import page from '@inzent/ui/styles/page.module.css';
import { useListInsurersQuery } from './api';
import { InsurerCard } from './components/InsurerCard';
import styles from './components/insurers.module.css';

const TABS: { value: PortalTab; label: string }[] = [
  { value: 'all', label: '전체' },
  ...INSURER_CATEGORIES.map((c) => ({ value: c as PortalTab, label: INSURER_CATEGORY_LABELS[c] })),
];
const FAX_MODE = {
  fixed: '청구 팩스 고정',
  customer_issued: '고객별 팩스 발급',
  online_only: '앱·온라인 접수만',
  unknown: '팩스 방식 미확인',
} as const;

/** 보험사 목록(UX-34). 포털 데이터(shared)에 서버 등록 정보(GET /v1/insurers)의 팩스 방식을 이름으로 맞춰 덧붙인다. */
export function InsurersPage() {
  const [tab, setTab] = useState<PortalTab>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const nonLife = useListInsurersQuery({ line: 'non_life' });
  const life = useListInsurersQuery({ line: 'life' });
  const modeByName = new Map(
    [...(nonLife.data?.items ?? []), ...(life.data?.items ?? [])].flatMap((i) => [
      [i.name, i.claimFaxMode] as const,
      [i.shortName, i.claimFaxMode] as const,
    ]),
  );
  const list = filterInsurers(tab, query, [], INSURERS);

  // 클립보드가 없거나 거부되면 '복사했습니다'를 띄우지 않는다
  const copy = async (number: string) => {
    try {
      if (!navigator.clipboard) return;
      await navigator.clipboard.writeText(number);
      setCopied(number);
    } catch {
      // 권한 거부 등 — 복사되지 않았으니 알리지 않는다
    }
  };

  return (
    <div className={page.stack}>
      <PageHeader title="보험사 목록" description="보험사별 설계·약관 포털, 고객센터, 청구 팩스를 찾습니다." />
      <InlineNotice tone="info">
        번호와 주소는 정리된 자료 기준이며 바뀔 수 있습니다. 사용 전 확인해 주세요.
      </InlineNotice>
      <section className={listStyles.card} aria-label="보험사 필터">
        <div className={listStyles.toolbar}>
          <div className={listStyles.search}>
            <span className={listStyles.searchButton} aria-hidden="true">
              <SearchIcon />
            </span>
            <input
              className={listStyles.searchInput}
              aria-label="보험사 검색"
              placeholder="보험사 이름·초성 검색(예: 삼성, ㅅㅅ)"
              type="search"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <p className={listStyles.count} aria-live="polite">
            전체 <strong>{list.length}</strong>곳
          </p>
        </div>
        <div className={listStyles.state}>
          <ToggleBadgeGroup aria-label="보험사 분류" value={tab} onChange={setTab} options={TABS} />
        </div>
      </section>
      {copied ? (
        <p role="status" className={page.note}>
          복사했습니다: {copied}
        </p>
      ) : null}
      {list.length === 0 ? (
        <EmptyState title="검색 결과가 없습니다." />
      ) : (
        <ul className={styles.grid}>
          {list.map((i) => {
            const mode = modeByName.get(i.name);
            return (
              <li key={i.id}>
                <InsurerCard insurer={i} faxMode={mode ? FAX_MODE[mode] : undefined} onCopy={(n) => void copy(n)} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
