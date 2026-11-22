import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { maskPhone } from '@bozone/shared';
import { Button, Notice, Select, TextField } from '@bozone/ui';
import { useListCustomersQuery } from '../api';
import { errorOf } from '../../../platform/api/errors';
import styles from './customers.module.css';

const PAGE = 20;

/** 고객 목록(검색·정렬·페이지) */
export function CustomerList() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'name' | 'recent'>('name');
  const [page, setPage] = useState(0);
  const list = useListCustomersQuery({ q: query || undefined, sort, limit: PAGE, offset: page * PAGE });
  const total = list.currentData?.total ?? 0;

  return (
    <>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>고객</h1>
        <Button onClick={() => navigate('/customers/new')}>고객 등록</Button>
      </div>
      <form
        className={styles.searchRow}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setQuery(q.trim());
        }}
      >
        <TextField
          label="이름·전화번호 검색"
          fieldClassName={styles.grow}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={50}
        />
        <Button type="submit" variant="secondary">
          검색
        </Button>
      </form>
      <Select
        label="정렬"
        options={[
          { value: 'name', label: '이름순' },
          { value: 'recent', label: '최근 수정순' },
        ]}
        placeholder="정렬"
        value={sort}
        onValueChange={(v) => (setSort((v || 'name') as 'name' | 'recent'), setPage(0))}
      />
      {list.isError ? (
        <Notice role="alert" tone="danger">
          {errorOf(list.error).message}
        </Notice>
      ) : !list.currentData ? (
        <p role="status" className={styles.muted}>
          불러오는 중…
        </p>
      ) : list.currentData.items.length === 0 ? (
        <Notice>{query ? `'${query}'에 맞는 고객이 없습니다.` : '아직 등록한 고객이 없습니다.'}</Notice>
      ) : (
        <>
          <p className={styles.muted} aria-live="polite">
            {total}명
          </p>
          <ul className={styles.list} aria-label="고객 목록">
            {list.currentData.items.map((c) => (
              <li key={c.id}>
                <Link to={`/customers/${c.id}`} className={styles.row}>
                  <strong>{c.name}</strong>
                  <span className={styles.muted}>
                    {[c.rrnMasked || c.birthDate, maskPhone(c.phone)].filter(Boolean).join(' · ') || '정보 없음'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {total > PAGE ? (
            <div className={styles.pager}>
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                이전
              </Button>
              <span className={styles.muted}>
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
