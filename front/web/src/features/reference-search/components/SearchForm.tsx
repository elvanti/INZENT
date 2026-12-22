import { useState, type FormEvent } from 'react';
import { Button, SearchIcon } from '@inzent/ui';
import listStyles from '@inzent/ui/styles/list.module.css';
import pageStyles from '@inzent/ui/styles/page.module.css';
import styles from './reference-search.module.css';

/** 검색창 + 찾기 버튼. 글자마다 부르지 않고 제출할 때만 검색어를 올린다(인증키 호출 수 절약) */
export function SearchForm({
  id,
  label,
  placeholder,
  onSearch,
}: {
  id: string;
  label: string;
  placeholder: string;
  onSearch: (q: string) => void;
}) {
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q) onSearch(q);
  };
  return (
    <form className={styles.form} onSubmit={submit} role="search">
      <div className={pageStyles.group}>
        <label htmlFor={id} className={pageStyles.label}>
          {label}
        </label>
        <div className={`${listStyles.search} ${styles.searchBox}`}>
          <span className={listStyles.searchButton} aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            id={id}
            className={listStyles.searchInput}
            type="search"
            autoComplete="off"
            placeholder={placeholder}
            maxLength={50}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      </div>
      <Button type="submit" disabled={!text.trim()}>
        찾기
      </Button>
    </form>
  );
}

/** 이전·다음 쪽 */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className={styles.pager}>
      <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        이전
      </Button>
      <span className={styles.pageText}>
        {page} / {pages}
      </span>
      <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        다음
      </Button>
    </div>
  );
}
