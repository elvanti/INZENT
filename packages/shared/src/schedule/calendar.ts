// 월간 캘린더(bocare 일정관리): 월요일 시작 6주 × 7칸. 앞뒤 달 날짜도 채운다.
import { scheduleAddDays, scheduleWeekday } from './dates.js';
import { groupScheduleByDate } from './expand.js';
import type { ScheduleEvent, ScheduleKind } from './types.js';

export interface ScheduleCalendarDay {
  /** 'YYYY-MM-DD' */
  date: string;
  /** 날짜(1~31). */
  day: number;
  /** 0=월요일 … 6=일요일. */
  weekday: number;
  /** 보고 있는 달의 날짜인지(앞뒤 달 칸은 false). */
  inMonth: boolean;
  isToday: boolean;
  events: ScheduleEvent[];
  counts: Partial<Record<ScheduleKind, number>>;
}

export interface ScheduleMonth {
  year: number;
  /** 1~12 */
  month: number;
  /** 6주. 주마다 7칸(월~일). */
  weeks: ScheduleCalendarDay[][];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 달 이동. month 는 1~12. */
export function scheduleShiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

/** 캘린더 칸 42개가 덮는 기간. 이 기간으로 일정을 만들어 scheduleMonthCalendar 에 넘긴다. */
export function scheduleMonthGridRange(year: number, month: number): { from: string; to: string } {
  const first = `${year}-${pad(month)}-01`;
  const from = scheduleAddDays(first, -scheduleWeekday(first));
  return { from, to: scheduleAddDays(from, 41) };
}

export function scheduleMonthCalendar(
  year: number,
  month: number,
  events: readonly ScheduleEvent[],
  today?: string,
): ScheduleMonth {
  const { from } = scheduleMonthGridRange(year, month);
  const byDate = groupScheduleByDate(events);
  const prefix = `${year}-${pad(month)}-`;
  const weeks: ScheduleCalendarDay[][] = [];
  for (let w = 0; w < 6; w++) {
    const week: ScheduleCalendarDay[] = [];
    for (let d = 0; d < 7; d++) {
      const date = scheduleAddDays(from, w * 7 + d);
      const dayEvents = byDate.get(date) ?? [];
      const counts: Partial<Record<ScheduleKind, number>> = {};
      for (const e of dayEvents) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      week.push({
        date,
        day: Number(date.slice(8, 10)),
        weekday: d,
        inMonth: date.startsWith(prefix),
        isToday: date === today,
        events: dayEvents,
        counts,
      });
    }
    weeks.push(week);
  }
  return { year, month, weeks };
}
