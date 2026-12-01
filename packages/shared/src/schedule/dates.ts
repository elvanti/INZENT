// 날짜 계산. 모두 'YYYY-MM-DD' 문자열을 UTC 자정 일수로 바꿔 계산한다(기기 시간대·서머타임과 무관).
import { normalizeDate } from '../coverage-analysis/dates.js';

const DAY_MS = 86_400_000;
const STRICT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, '0');

export function scheduleIsLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 'YYYY-MM-DD' 꼴이고 실제 있는 날짜인지. */
export function scheduleIsValidDate(s: string): boolean {
  const m = STRICT_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

function fromDayNumber(n: number): string {
  const dt = new Date(n * DAY_MS);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** date 에 days 일을 더한 날짜. */
export function scheduleAddDays(date: string, days: number): string {
  return fromDayNumber(dayNumber(date) + days);
}

/** to − from (일). 같은 날이면 0, to 가 앞이면 음수. */
export function scheduleDaysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** 0=월요일 … 6=일요일. */
export function scheduleWeekday(date: string): number {
  return (new Date(dayNumber(date) * DAY_MS).getUTCDay() + 6) % 7;
}

/**
 * 해마다 반복하는 월·일(생일·기념일)의 그해 날짜. 없는 월·일이면 null.
 * 2월 29일은 평년에 2월 28일로 놓는다. [제안]
 */
export function scheduleYearlyDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1) return null;
  if (month === 2 && day === 29) return `${year}-02-${scheduleIsLeapYear(year) ? '29' : '28'}`;
  if (day > daysInMonth(2000, month)) return null; // 2000년은 윤년이라 2월 29일까지 허용 범위가 가장 넓다
  return `${year}-${pad(month)}-${pad(day)}`;
}

export type ScheduleMaturityResolution =
  { date: string; reason?: undefined } | { date: null; reason: 'no_birth_date' | 'unknown_format' | 'invalid_date' };

// 한 자리 나이 만기('5세 만기', 어린이보험)도 읽는다
const AGE_RE = /(\d{1,3})\s*세/;

/**
 * 증권 만기 표기 → 날짜.
 * - 'YYYY-MM-DD'·'2045.03.01'·'2045년 3월 1일' 같은 날짜 표기는 그 날짜.
 * - '100세 만기'·'90세만기' 는 생년월일 + N년(만 나이 기준 생일). [제안] 보험나이·계약 해당일 기준과 다를 수 있다.
 * - 날짜도 'N세'도 아니면 unknown_format. 'N세'인데 생년월일이 없으면 no_birth_date.
 */
export function scheduleResolveMaturity(endDate: string, birthDate: string | null): ScheduleMaturityResolution {
  const raw = endDate.trim();
  if (/\d{4}\s*[-./년]/.test(raw)) {
    const d = normalizeDate(raw);
    return d ? { date: d } : { date: null, reason: 'invalid_date' };
  }
  const m = AGE_RE.exec(raw);
  if (!m) return { date: null, reason: 'unknown_format' };
  if (!birthDate || !scheduleIsValidDate(birthDate)) return { date: null, reason: 'no_birth_date' };
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const d = scheduleYearlyDate(by + Number(m[1]), bm, bd);
  return d ? { date: d } : { date: null, reason: 'invalid_date' };
}

/** 'D-7', 'D-DAY', 'D+2'. dday = 일정 날짜 − 오늘. */
export function scheduleFormatDday(dday: number): string {
  if (dday === 0) return 'D-DAY';
  return dday > 0 ? `D-${dday}` : `D+${-dday}`;
}
