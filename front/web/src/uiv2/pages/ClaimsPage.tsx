import { useState } from 'react';
import { useListClaimsPageQuery } from '../../features/claims';
import { PlusIcon } from '../ui/icons';
import { LinkButton, PageHead, Pager, SearchField, Segment } from '../ui/kit';
import { ClaimRows } from './ClaimRows';
import s from './ListPage.module.css';

const PAGE = 20;
type Tab = 'all' | 'drafting' | 'untact' | 'failed' | 'completed';
const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'drafting', label: '작성 중' },
  { value: 'untact', label: '비대면 대기' },
  { value: 'failed', label: '전송 실패' },
  { value: 'completed', label: '완료' },
];
const SORTS = [
  { value: 'date', label: '최신' },
  { value: 'name', label: '이름' },
  { value: 'status', label: '상태' },
] as const;

/** v2 청구 목록: 머리 · 상태 탭(건수) · 검색 + 정렬 · 줄 카드 · 쪽. 작성·상세는 아직 v1 화면 */
export function ClaimsPage() {
  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'date' | 'name' | 'status'>('date');
  const [page, setPage] = useState(0);
  const list = useListClaimsPageQuery({
    tab,
    q: q || undefined,
    sort,
    dir: sort === 'date' ? 'desc' : 'asc',
    limit: PAGE,
    offset: page * PAGE,
  });
  const counts = list.data?.tabCounts;
  const reset = () => setPage(0);

  return (
    <div>
      <PageHead title="청구" sub={counts ? `전체 ${counts.all.toLocaleString()}건` : ' '}>
        <LinkButton href="/claims/new" icon={<PlusIcon size={20} />}>
          새 청구서
        </LinkButton>
      </PageHead>

      <div className={s.tools}>
        <Segment
          label="상태"
          value={tab}
          options={TABS.map((t) => ({
            value: t.value,
            label: (
              <>
                {t.label}
                {counts && <span className={s.count}>{counts[t.value]}</span>}
              </>
            ),
          }))}
          onChange={(v) => {
            setTab(v);
            reset();
          }}
        />
      </div>
      <div className={s.tools}>
        <SearchField
          label="고객 이름으로 찾기"
          onSearch={(v) => {
            setQ(v);
            reset();
          }}
        />
        <Segment
          label="정렬"
          value={sort}
          options={SORTS}
          onChange={(v) => {
            setSort(v);
            reset();
          }}
        />
      </div>

      <ClaimRows
        items={list.data?.items}
        empty={q ? `'${q}'에 맞는 청구서가 없어요` : '이 상태의 청구서가 없어요'}
        error={list.isError}
      />
      <Pager page={page} pages={Math.ceil((list.data?.total ?? 0) / PAGE)} onPage={setPage} />
    </div>
  );
}
