import { useState } from 'react';
import { useListCustomersQuery } from '../../features/customers';
import { monthDay } from '../../platform/format';
import { ChevronRightIcon, PlusIcon } from '../ui/icons';
import { EmptyRow, LinkButton, PageHead, Pager, SearchField, Segment } from '../ui/kit';
import s from './ListPage.module.css';

const PAGE = 20;
const SORTS = [
  { value: 'recent', label: '최근 수정' },
  { value: 'name', label: '이름' },
] as const;
const GENDER = { M: '남성', F: '여성' } as const;

// 010-1234-5678 꼴로만 보여 준다(저장값은 숫자)
const phoneText = (p: string | null) => (p ? p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3') : '연락처 없음');
const birthText = (b: string | null) => (b ? b.replaceAll('-', '.') : null);

/** v2 고객 목록: 머리 · 검색 + 정렬 · 줄 카드 · 쪽. 등록·상세·엑셀은 아직 v1 화면 */
export function CustomersPage() {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [page, setPage] = useState(0);
  const list = useListCustomersQuery({ q: q || undefined, sort, limit: PAGE, offset: page * PAGE });
  const total = list.data?.total ?? 0;

  return (
    <div>
      <PageHead title="고객" sub={list.data ? `전체 ${total.toLocaleString()}명` : ' '}>
        <LinkButton href="/customers/import" tone="secondary">
          엑셀 일괄 등록
        </LinkButton>
        <LinkButton href="/customers/new" icon={<PlusIcon size={20} />}>
          고객 등록
        </LinkButton>
      </PageHead>

      <div className={s.tools}>
        <SearchField
          label="이름·연락처로 찾기"
          onSearch={(v) => {
            setQ(v);
            setPage(0);
          }}
        />
        <Segment
          label="정렬"
          value={sort}
          options={SORTS}
          onChange={(v) => {
            setSort(v);
            setPage(0);
          }}
        />
      </div>

      <ul className={s.rows} aria-busy={list.isFetching}>
        {(list.data?.items ?? []).map((c) => (
          <li key={c.id}>
            <a className={s.row} href={`/customers/${c.id}`}>
              <span className={s.av}>{c.name.slice(0, 1)}</span>
              <span className={s.who}>
                <b>{c.name}</b>
                <small>
                  {[c.gender ? GENDER[c.gender] : null, birthText(c.birthDate)].filter(Boolean).join(' · ') ||
                    '정보 없음'}
                </small>
              </span>
              <span className={s.phone}>{phoneText(c.phone)}</span>
              <span className={s.date}>
                <small>최근 수정</small>
                {monthDay(c.updatedAt)}
              </span>
              <ChevronRightIcon size={16} className={s.chev} />
            </a>
          </li>
        ))}
        {list.data?.items.length === 0 && (
          <EmptyRow>{q ? `'${q}'에 맞는 고객이 없어요` : '아직 고객이 없어요. 고객을 등록해 보세요.'}</EmptyRow>
        )}
        {list.isError && <EmptyRow>고객 목록을 불러오지 못했어요</EmptyRow>}
      </ul>
      <Pager page={page} pages={Math.ceil(total / PAGE)} onPage={setPage} />
    </div>
  );
}
