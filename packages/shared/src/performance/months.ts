// 월 단위 계산. 오늘·기준월은 항상 인자로 받는다.
import type { YearMonth } from './types.js';

const YM_RE = /^(\d{4})-(\d{2})$/;

/** 'YYYY-MM-DD' 또는 'YYYY-MM' → 'YYYY-MM'. 형식이 아니면 null. */
export function toYearMonth(date: string | null | undefined): YearMonth | null {
  if (!date) return null;
  // 전체가 YYYY-MM 또는 YYYY-MM-DD 여야 한다('2026-1101' 같은 값의 앞부분만 읽지 않게)
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(date);
  if (!m) return null;
  const mo = Number(m[2]);
  return mo >= 1 && mo <= 12 ? `${m[1]}-${m[2]}` : null;
}

function parse(ym: YearMonth): [number, number] {
  const m = YM_RE.exec(ym);
  if (!m) throw new Error(`YYYY-MM 형식이 아닙니다: ${ym}`);
  return [Number(m[1]), Number(m[2])];
}

/** ym 에 n 개월을 더한다(음수 가능). */
export function addMonths(ym: YearMonth, n: number): YearMonth {
  const [y, m] = parse(ym);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** b − a (개월). */
export function monthsBetween(a: YearMonth, b: YearMonth): number {
  const [ay, am] = parse(a);
  const [by, bm] = parse(b);
  return (by - ay) * 12 + (bm - am);
}
