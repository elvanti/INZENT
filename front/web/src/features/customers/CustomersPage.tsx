import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { maskPhone } from '@inzent/shared';
import { Button, EmptyState, InlineNotice, PageHeader, StatusBadge } from '@inzent/ui';
import control from '@inzent/ui/styles/control.module.css';
import pageStyles from '@inzent/ui/styles/page.module.css';
import { useListCustomersQuery } from './api';
import { errorOf } from '../../platform/api/errors';
import styles from './components/customers.module.css';

const PAGE = 20;
type Sort = 'name' | 'recent';

/** 고객 목록(검색·정렬·페이지) */
export function CustomersPage() {
  const navigate = useNavigate();
  const bulkHintId = useId();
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

  return (
    <>
      <PageHeader title="고객" actions={<Button onClick={() => navigate('/customers/new')}>고객 등록</Button>} />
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
          <input
            className={control.control}
            aria-label="이름·전화번호 검색"
            placeholder="이름·전화번호 검색"
            type="search"
            autoComplete="off"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={50}
          />
          <Button type="submit" variant="secondary">
            검색
          </Button>
        </form>
        <select
          className={`${control.control} ${styles.sort}`}
          aria-label="정렬"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as Sort);
            setPage(0);
          }}
        >
          <option value="name">이름순</option>
          <option value="recent">최근 수정순</option>
        </select>
        <Button variant="secondary" disabled aria-describedby={bulkHintId}>
          일괄 업로드
        </Button>
        <span id={bulkHintId} className={pageStyles.hint}>
          준비 중
        </span>
      </div>
      {list.isError ? (
        <InlineNotice role="alert" tone="danger">
          {errorOf(list.error).message}
        </InlineNotice>
      ) : !list.currentData ? (
        <p role="status" className={pageStyles.note}>
          불러오는 중…
        </p>
      ) : list.currentData.items.length === 0 ? (
        <EmptyState title={query ? `'${query}'에 맞는 고객이 없습니다.` : '아직 등록한 고객이 없습니다.'} />
      ) : (
        <>
          <p className={styles.count} aria-live="polite">
            {total}명
          </p>
          <div className={pageStyles.tableWrap}>
            <table className={styles.table} aria-label="고객 목록">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>생년월일·주민번호</th>
                  <th>휴대폰</th>
                  <th>성별</th>
                </tr>
              </thead>
              <tbody>
                {list.currentData.items.map((c) => (
                  <tr key={c.id}>
                    <td className={styles.nameCell}>
                      <Link to={`/customers/${c.id}`}>{c.name}</Link>
                    </td>
                    <td className={styles.mutedCell}>{c.rrnMasked || c.birthDate || '-'}</td>
                    <td className={styles.mutedCell}>{maskPhone(c.phone) || '-'}</td>
                    <td>{c.gender ? <StatusBadge>{c.gender === 'M' ? '남' : '여'}</StatusBadge> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > PAGE ? (
            <div className={styles.pages}>
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                이전
              </Button>
              <span className={pageStyles.note}>
                {page + 1} / {Math.ceil(total / PAGE)}
              </span>
              <Button variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>
                다음
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
