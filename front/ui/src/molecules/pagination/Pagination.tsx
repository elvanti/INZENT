import { ChevronLeftIcon, ChevronRightIcon } from '../../atoms/icons';
import focus from '../../styles/focus.module.css';
import styles from './Pagination.module.css';

export interface PaginationProps {
  /** 지금 쪽(0부터) */
  page: number;
  /** 전체 쪽 수. 1 이하면 그리지 않는다 */
  pageCount: number;
  onChange: (page: number) => void;
  /** 지금 쪽 둘레에 보이는 쪽 번호 수 */
  window?: number;
  'aria-label'?: string;
}

/** 보이는 쪽 번호(0부터). 둘레 밖의 첫 쪽·끝 쪽은 따로 두고, 두 쪽 이상 떨어지면 '…'(null). 한 쪽만 비면 그 쪽을 보인다 */
export function pageItems(page: number, pageCount: number, window: number): (number | null)[] {
  const count = Math.min(window, pageCount);
  const start = Math.max(0, Math.min(page - Math.floor(window / 2), pageCount - count));
  const end = start + count - 1;
  const last = pageCount - 1;
  const items: (number | null)[] = [];
  if (start > 0) items.push(0, ...(start === 2 ? [1] : start > 2 ? [null] : []));
  for (let p = start; p <= end; p++) items.push(p);
  if (end < last) items.push(...(end === last - 2 ? [last - 1] : end < last - 2 ? [null] : []), last);
  return items;
}

/** ‹ · 쪽 번호 · ›(시안 08 고객 목록-03: 1 2 3 … 16). 이전·다음은 아이콘만 보이고 이름은 읽힌다 */
export function Pagination({
  page,
  pageCount,
  onChange,
  window = 3,
  'aria-label': label = '쪽 이동',
}: PaginationProps) {
  if (pageCount <= 1) return null;
  const cls = `${styles.item} ${focus.ring}`;
  return (
    <nav className={styles.root} aria-label={label}>
      <button
        type="button"
        className={`${cls} ${styles.step}`}
        aria-label="이전"
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeftIcon />
      </button>
      {pageItems(page, pageCount, window).map((p, i) =>
        p === null ? (
          <span key={`gap-${i}`} className={styles.gap} aria-hidden="true">
            …
          </span>
        ) : (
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
        ),
      )}
      <button
        type="button"
        className={`${cls} ${styles.step}`}
        aria-label="다음"
        disabled={page >= pageCount - 1}
        onClick={() => onChange(page + 1)}
      >
        <ChevronRightIcon />
      </button>
    </nav>
  );
}
