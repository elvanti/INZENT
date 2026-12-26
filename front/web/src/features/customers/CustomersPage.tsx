import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { maskPhone } from '@yuzu/shared';
import {
  Avatar,
  Badge,
  Button,
  ChevronDownIcon,
  EmptyState,
  InlineNotice,
  PageHeader,
  Pagination,
  PlusIcon,
  SearchIcon,
} from '@yuzu/ui';
import listStyles from '@yuzu/ui/styles/list.module.css';
import pageStyles from '@yuzu/ui/styles/page.module.css';
import { useListCustomerOverviewQuery } from './api';
import {
  LOOKUP_LABELS,
  LOOKUP_STATES,
  LOOKUP_TONES,
  NEXT_FILTERS,
  NEXT_LABELS,
  nextConsultLabel,
  subLine,
  todoOf,
  type LookupState,
  type NextFilter,
} from './model/overview';
import styles from './components/customers.module.css';
import { errorOf } from '../../platform/api/errors';

const PAGE = 20;
type Sort = 'name' | 'next';

/**
 * 결과가 도착한 고객의 할 일 칸을 '미청구 48만원 · 알릴의무 2건'으로 그리는 함수(미청구 feature 가 브라우저에서 제출본을 풀어 계산한다).
 * 풀지 못하면 fallback(기본 문구)을 그린다. app 이 조합해 넘긴다(미청구 feature 가 customers 를 가져다 써서 여기서 가져오면 순환이 된다).
 */
export type CustomerTodoRender = (customerId: string, fallback: ReactNode) => ReactNode;

/** 고객 목록(시안 08 고객 목록-03): 오늘 만날 고객(today, 영업 feature 가 그린다) + 조회 상태·다음 상담·할 일 표 */
export function CustomersPage({ today, renderTodo }: { today?: ReactNode; renderTodo?: CustomerTodoRender }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [lookup, setLookup] = useState<LookupState | ''>('');
  const [next, setNext] = useState<NextFilter | ''>('');
  const [sort, setSort] = useState<Sort>('next');
  const [page, setPage] = useState(0);
  const list = useListCustomerOverviewQuery({
    q: query || undefined,
    lookup: lookup || undefined,
    next: next || undefined,
    sort,
    limit: PAGE,
    offset: page * PAGE,
  });
  const total = list.currentData?.total ?? 0;
  const items = list.currentData?.items ?? [];
  const nowMs = Date.now();
  // 뒤 페이지가 (그 사이 삭제로) 비었으면 앞 페이지로 물러난다(페이지 단추가 사라져 돌아갈 수 없게 되지 않게)
  const emptyLater = page > 0 && list.currentData?.items.length === 0;
  useEffect(() => {
    if (emptyLater) setPage((p) => Math.max(0, Math.min(p - 1, Math.ceil(total / PAGE) - 1)));
  }, [emptyLater, total]);

  // 표 머리를 눌러 정렬한다(서버가 이름순·다음 상담 가까운 순을 안다)
  const sortHead = (key: Sort, label: string) => (
    <th scope="col" aria-sort={sort === key ? 'ascending' : undefined}>
      <button
        type="button"
        className={listStyles.sortButton}
        aria-label={`${label}순 정렬`}
        onClick={() => {
          setSort(key);
          setPage(0);
        }}
      >
        {label}
        {/* 시안: 지금 정렬한 칸에만 아래 화살표 */}
        {sort === key ? <ChevronDownIcon aria-hidden="true" /> : null}
      </button>
    </th>
  );
  const filtered = Boolean(query || lookup || next);
  const first = page * PAGE + 1;

  return (
    <div className={pageStyles.screen} data-control-look="soft">
      <PageHeader
        title="고객"
        actions={
          <>
            <Button variant="outline" className={styles.headAction} onClick={() => navigate('/customers/import')}>
              엑셀 일괄 등록
            </Button>
            <Button icon={<PlusIcon />} className={styles.headAction} onClick={() => navigate('/customers/new')}>
              고객 등록
            </Button>
          </>
        }
      />
      {today}
      <section className={listStyles.card} aria-label="고객">
        <div className={listStyles.toolbar}>
          <div className={styles.toolbarStart}>
            <form
              className={listStyles.search}
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                setPage(0);
                setQuery(q.trim());
              }}
            >
              <button type="submit" className={listStyles.searchButton} aria-label="검색">
                <SearchIcon aria-hidden="true" />
              </button>
              <input
                className={listStyles.searchInput}
                aria-label="이름·전화번호 검색"
                placeholder="이름이나 전화번호로 찾기"
                type="search"
                autoComplete="off"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                maxLength={50}
              />
            </form>
            <div className={listStyles.filters}>
              <label className={listStyles.filter}>
                <select
                  aria-label="조회 상태"
                  value={lookup}
                  data-active={lookup ? '' : undefined}
                  onChange={(e) => {
                    setLookup(e.target.value as LookupState | '');
                    setPage(0);
                  }}
                >
                  <option value="">조회 상태: 전체</option>
                  {LOOKUP_STATES.map((s) => (
                    <option key={s} value={s}>
                      조회 상태: {LOOKUP_LABELS[s]}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon aria-hidden="true" />
              </label>
              <label className={listStyles.filter}>
                <select
                  aria-label="다음 상담"
                  value={next}
                  data-active={next ? '' : undefined}
                  onChange={(e) => {
                    setNext(e.target.value as NextFilter | '');
                    setPage(0);
                  }}
                >
                  <option value="">다음 상담: 전체</option>
                  {NEXT_FILTERS.map((s) => (
                    <option key={s} value={s}>
                      다음 상담: {NEXT_LABELS[s]}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon aria-hidden="true" />
              </label>
            </div>
          </div>
          {list.currentData ? (
            <p className={listStyles.count} aria-live="polite">
              {filtered ? '찾은 고객' : '전체'} <strong>{total}명</strong>
            </p>
          ) : null}
        </div>
        {list.isError ? (
          <div className={listStyles.state}>
            <InlineNotice role="alert" tone="danger">
              {errorOf(list.error).message}
            </InlineNotice>
          </div>
        ) : !list.currentData ? (
          <p role="status" className={`${pageStyles.note} ${listStyles.state}`}>
            불러오는 중…
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            title={
              query && !lookup && !next
                ? `'${query}'에 맞는 고객이 없습니다.`
                : filtered
                  ? '조건에 맞는 고객이 없습니다.'
                  : '아직 등록한 고객이 없습니다.'
            }
          />
        ) : (
          <>
            <div className={pageStyles.tableWrap}>
              <table className={listStyles.table} aria-label="고객 목록">
                <thead>
                  <tr>
                    {sortHead('name', '고객')}
                    <th scope="col">휴대폰</th>
                    <th scope="col">조회 상태</th>
                    {sortHead('next', '다음 상담')}
                    <th scope="col">할 일</th>
                    <th scope="col" aria-label="바로 가기" />
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => {
                    const when = nextConsultLabel(c.nextConsultAt, nowMs);
                    const todo = todoOf(c, nowMs);
                    const sub = subLine(c);
                    return (
                      <tr key={c.id}>
                        <td>
                          <span className={listStyles.nameCell}>
                            <Avatar name={c.name} />
                            <span className={listStyles.who}>
                              {/* 줄 전체를 누를 수 있게 링크를 줄 크기로 늘린다(CSS) */}
                              <Link to={`/customers/${c.id}`} className={listStyles.rowLink}>
                                {c.name}
                              </Link>
                              {sub ? <span className={styles.sub}>{sub}</span> : null}
                            </span>
                          </span>
                        </td>
                        <td className={styles.phone}>{maskPhone(c.phone) || '-'}</td>
                        <td>
                          <Badge size="lg" tone={LOOKUP_TONES[c.lookup.state]}>
                            {LOOKUP_LABELS[c.lookup.state]}
                          </Badge>
                        </td>
                        <td className={styles.next} data-today={when?.today ? '' : undefined}>
                          {when ? when.text : <span className={styles.none}>-</span>}
                        </td>
                        <td className={styles.todo} data-tone={todo.tone}>
                          {todo.summary && renderTodo ? renderTodo(c.id, todo.text) : todo.text}
                        </td>
                        <td className={listStyles.rowAction}>
                          <Button
                            variant={todo.action.plain ? 'ghost' : todo.action.strong ? 'primary' : 'tonal'}
                            className={todo.action.plain ? styles.plainAction : undefined}
                            aria-label={`${c.name} ${todo.action.label}`}
                            onClick={() => navigate(todo.action.to)}
                          >
                            {todo.action.label}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className={listStyles.pagesRow}>
              <Pagination page={page} pageCount={Math.ceil(total / PAGE)} onChange={setPage} />
              <p className={listStyles.range}>
                {total}명 중 {first}~{first + items.length - 1}
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
