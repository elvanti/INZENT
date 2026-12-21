import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { maskPhone } from '@inzent/shared';
import {
  Avatar,
  Button,
  ChevronRightIcon,
  ChevronSelectorIcon,
  EmptyState,
  FileIcon,
  InlineNotice,
  PageHeader,
  Pagination,
  PlusIcon,
  SearchIcon,
} from '@inzent/ui';
import pageStyles from '@inzent/ui/styles/page.module.css';
import { useListCustomersQuery } from './api';
import { errorOf } from '../../platform/api/errors';
import styles from './components/customers.module.css';

const PAGE = 20;
type Sort = 'name' | 'recent';
const pad = (n: number) => String(n).padStart(2, '0');
/** 12.14 */
const shortDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
};

/** 고객 목록(검색·정렬·페이지) */
export function CustomersPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [page, setPage] = useState(0);
  const list = useListCustomersQuery({ q: query || undefined, sort, limit: PAGE, offset: page * PAGE });
  const total = list.currentData?.total ?? 0;
  // 뒤 페이지가 (그 사이 삭제로) 비었으면 앞 페이지로 물러난다(페이지 단추가 사라져 돌아갈 수 없게 되지 않게)
  const emptyLater = page > 0 && list.currentData?.items.length === 0;
  useEffect(() => {
    if (emptyLater) setPage((p) => Math.max(0, Math.min(p - 1, Math.ceil(total / PAGE) - 1)));
  }, [emptyLater, total]);

  // 표 머리를 눌러 정렬한다(서버가 이름순·최근 수정순만 안다)
  const sortHead = (key: Sort, label: string) => (
    <th scope="col" aria-sort={sort === key ? (key === 'name' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        className={styles.sortButton}
        aria-label={`${label}순 정렬`}
        onClick={() => {
          setSort(key);
          setPage(0);
        }}
      >
        {label}
        <ChevronSelectorIcon aria-hidden="true" />
      </button>
    </th>
  );

  return (
    <>
      <PageHeader
        title="고객"
        actions={
          <>
            <Button variant="secondary" icon={<FileIcon />} onClick={() => navigate('/customers/import')}>
              엑셀 일괄 등록
            </Button>
            <Button icon={<PlusIcon />} onClick={() => navigate('/customers/new')}>
              고객 등록
            </Button>
          </>
        }
      />
      <section className={styles.card} aria-label="고객">
        <div className={styles.toolbar}>
          <form
            className={styles.search}
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              setQuery(q.trim());
            }}
          >
            <button type="submit" className={styles.searchButton} aria-label="검색">
              <SearchIcon aria-hidden="true" />
            </button>
            <input
              className={styles.searchInput}
              aria-label="이름·전화번호 검색"
              placeholder="이름·전화번호로 찾기"
              type="search"
              autoComplete="off"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={50}
            />
          </form>
          {list.currentData ? (
            <p className={styles.count} aria-live="polite">
              전체 <strong>{total}</strong>명
            </p>
          ) : null}
        </div>
        {list.isError ? (
          <div className={styles.state}>
            <InlineNotice role="alert" tone="danger">
              {errorOf(list.error).message}
            </InlineNotice>
          </div>
        ) : !list.currentData ? (
          <p role="status" className={`${pageStyles.note} ${styles.state}`}>
            불러오는 중…
          </p>
        ) : list.currentData.items.length === 0 ? (
          <EmptyState title={query ? `'${query}'에 맞는 고객이 없습니다.` : '아직 등록한 고객이 없습니다.'} />
        ) : (
          <>
            <div className={pageStyles.tableWrap}>
              <table className={styles.table} aria-label="고객 목록">
                <thead>
                  <tr>
                    {sortHead('name', '이름')}
                    <th scope="col">주민등록번호</th>
                    <th scope="col">휴대폰</th>
                    <th scope="col">성별</th>
                    {sortHead('recent', '최근 수정')}
                    <th scope="col" className={styles.goCell} aria-label="열기" />
                  </tr>
                </thead>
                <tbody>
                  {list.currentData.items.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <span className={styles.nameCell}>
                          <Avatar name={c.name} />
                          {/* 줄 전체를 누를 수 있게 링크를 줄 크기로 늘린다(CSS) */}
                          <Link to={`/customers/${c.id}`} className={styles.rowLink}>
                            {c.name}
                          </Link>
                        </span>
                      </td>
                      <td>{c.rrnMasked || c.birthDate || '-'}</td>
                      <td>{maskPhone(c.phone) || '-'}</td>
                      <td>{c.gender ? (c.gender === 'M' ? '남성' : '여성') : '-'}</td>
                      <td>{shortDate(c.updatedAt)}</td>
                      <td className={styles.goCell}>
                        <ChevronRightIcon aria-hidden="true" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.pages}>
              <Pagination page={page} pageCount={Math.ceil(total / PAGE)} onChange={setPage} />
            </div>
          </>
        )}
      </section>
    </>
  );
}
