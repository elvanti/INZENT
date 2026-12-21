import { ChevronLeftIcon, ChevronRightIcon } from '../../atoms/icons';
import focus from '../../styles/focus.module.css';
import styles from './Pagination.module.css';

export interface PaginationProps {
  /** 지금 쪽(0부터) */
  page: number;
  /** 전체 쪽 수. 1 이하면 그리지 않는다 */
  pageCount: number;
  onChange: (page: number) => void;
  /** 한 번에 보이는 쪽 번호 수 */
  window?: number;
  'aria-label'?: string;
}

/** 이전 · 쪽 번호 · 다음. 번호는 지금 쪽을 가운데 두고 window 개만 보인다 */
export function Pagination({
  page,
  pageCount,
  onChange,
  window = 5,
  'aria-label': label = '쪽 이동',
}: PaginationProps) {
  if (pageCount <= 1) return null;
  const start = Math.max(0, Math.min(page - Math.floor(window / 2), pageCount - window));
  const pages = Array.from({ length: Math.min(window, pageCount) }, (_, i) => start + i);
  const cls = `${styles.item} ${focus.ring}`;
  return (
    <nav className={styles.root} aria-label={label}>
      <button
        type="button"
        className={`${cls} ${styles.step}`}
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeftIcon />
        이전
      </button>
      {pages.map((p) => (
        <button
          key={p}
          type="button"
          className={cls}
          aria-label={`${p + 1}쪽`}
          aria-current={p === page ? 'page' : undefined}
          onClick={() => onChange(p)}
        >
          {p + 1}
        </button>
      ))}
      <button
        type="button"
        className={`${cls} ${styles.step}`}
        disabled={page >= pageCount - 1}
        onClick={() => onChange(page + 1)}
      >
        다음
        <ChevronRightIcon />
      </button>
    </nav>
  );
}
