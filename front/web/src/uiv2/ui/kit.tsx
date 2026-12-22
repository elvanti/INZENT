// v2 화면 공용 부품(규정 "버튼·입력"·"카드·목록"). 화면마다 같은 모양을 되풀이하지 않으려고 모아 둔다.
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon } from './icons';
import s from './kit.module.css';

/** 판 안 화면 머리: 제목 + 보조 글 + 오른쪽 행동(주 버튼 하나) */
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className={s.head}>
      <div>
        <h1 className={s.title}>{title}</h1>
        {sub != null && <p className={s.sub}>{sub}</p>}
      </div>
      {children && <div className={s.actions}>{children}</div>}
    </div>
  );
}

export function LinkButton({
  href,
  tone = 'primary',
  icon,
  children,
}: {
  href: string;
  tone?: 'primary' | 'secondary';
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <a className={s.btn} data-tone={tone} href={href}>
      {icon}
      {children}
    </a>
  );
}

/** 채운 회색 알약 검색칸. 잠깐 멈추면(250ms) onSearch */
export function SearchField({ label, onSearch }: { label: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState('');
  useEffect(() => {
    const t = setTimeout(() => onSearch(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text, onSearch]);
  return (
    <label className={s.search}>
      <SearchIcon size={18} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={label} aria-label={label} />
    </label>
  );
}

/** 알약 세그먼트(한 개 고르기) */
export function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={s.seg} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 이전 · 쪽 번호(최대 5) · 다음 */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const start = Math.max(0, Math.min(page - 2, pages - 5));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  return (
    <nav className={s.pager} aria-label="쪽 이동">
      <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="이전 쪽">
        <ChevronLeftIcon size={16} />
      </button>
      {nums.map((n) => (
        <button key={n} type="button" aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>
          {n + 1}
        </button>
      ))}
      <button type="button" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label="다음 쪽">
        <ChevronRightIcon size={16} />
      </button>
    </nav>
  );
}

/** 목록 빈 상태·오류 한 줄 카드 */
export function EmptyRow({ children }: { children: ReactNode }) {
  return <li className={s.empty}>{children}</li>;
}

/** 달 이동: ‹ 2026년 12월 › + 다른 달이면 [이번 달] */
export function MonthNav({ month, onMonth }: { month: Date; onMonth: (d: Date) => void }) {
  const now = new Date();
  const go = (n: number) => onMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const thisMonth = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth();
  return (
    <div className={s.month}>
      <button type="button" className={s.round} onClick={() => go(-1)} aria-label="이전 달">
        <ChevronLeftIcon size={16} />
      </button>
      <b aria-live="polite">
        {month.getFullYear()}년 {month.getMonth() + 1}월
      </b>
      <button type="button" className={s.round} onClick={() => go(1)} aria-label="다음 달">
        <ChevronRightIcon size={16} />
      </button>
      {!thisMonth && (
        <button
          type="button"
          className={s.thisMonth}
          onClick={() => onMonth(new Date(now.getFullYear(), now.getMonth(), 1))}
        >
          이번 달
        </button>
      )}
    </div>
  );
}
