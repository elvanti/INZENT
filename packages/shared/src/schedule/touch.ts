// 고객터치 대상('만기/기념일 리스트'): 오늘부터 종류별 리드 기간 안에 오는 일정 + 완료 표시가 빠진 지난 상담.
import { scheduleAddDays, scheduleDaysBetween, scheduleFormatDday } from './dates.js';
import { buildScheduleEvents, compareScheduleEvents, type ScheduleBuildOptions } from './expand.js';
import type { ScheduleEvent, ScheduleKind, ScheduleSources } from './types.js';

/** 종류별로 며칠 전부터 알려 줄지. [제안] */
export const SCHEDULE_DEFAULT_LEAD_DAYS: Readonly<Record<ScheduleKind, number>> = {
  consultation: 3,
  birthday: 7,
  anniversary: 7,
  policy_maturity: 30,
  car_insurance: 30,
  fire_insurance: 30,
  disclaimer_end: 30,
};

/** 지난 상담 예정(완료 표시 누락)을 며칠 전까지 거슬러 볼지. [제안] */
export const SCHEDULE_OVERDUE_LOOKBACK_DAYS = 30;

export interface ScheduleTouch {
  event: ScheduleEvent;
  /** 일정 날짜 − 오늘(일). 지난 상담이면 음수. */
  dday: number;
  /** 'D-7', 'D-DAY', 'D+2' */
  ddayLabel: string;
  /** 날짜가 지났는데 완료 표시가 없는 상담. */
  overdue: boolean;
}

export interface ScheduleTouchOptions extends ScheduleBuildOptions {
  leadDays?: Partial<Record<ScheduleKind, number>> | undefined;
  overdueLookbackDays?: number | undefined;
}

/**
 * 오늘(today, 'YYYY-MM-DD') 기준 고객터치 목록.
 * - 지난 상담 예정이 맨 위(오래된 것부터), 그다음 D-day 가까운 순.
 * - 완료한 상담은 넣지 않는다. 오늘 상담은 시각과 상관없이 D-DAY 다(날짜 단위).
 */
export function scheduleUpcomingTouches(
  sources: ScheduleSources,
  today: string,
  options: ScheduleTouchOptions = {},
): ScheduleTouch[] {
  // 값이 undefined 인 덮어쓰기는 무시한다(기본값을 undefined 로 덮으면 최대 리드가 NaN 이 되어 기간이 깨진다)
  const lead = {
    ...SCHEDULE_DEFAULT_LEAD_DAYS,
    ...Object.fromEntries(Object.entries(options.leadDays ?? {}).filter(([, v]) => v !== undefined)),
  } as typeof SCHEDULE_DEFAULT_LEAD_DAYS;
  const lookback = Math.max(0, options.overdueLookbackDays ?? SCHEDULE_OVERDUE_LOOKBACK_DAYS);
  const maxLead = Math.max(0, ...Object.values(lead));
  const { events } = buildScheduleEvents(
    sources,
    { from: scheduleAddDays(today, -lookback), to: scheduleAddDays(today, maxLead) },
    options,
  );
  const out: ScheduleTouch[] = [];
  for (const event of events) {
    if (event.kind === 'consultation' && event.consultStatus === 'done') continue;
    const dday = scheduleDaysBetween(today, event.date);
    const overdue = event.kind === 'consultation' && dday < 0;
    if (!overdue && (dday < 0 || dday > Math.max(0, lead[event.kind]))) continue;
    out.push({ event, dday, ddayLabel: scheduleFormatDday(dday), overdue });
  }
  return out.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    return compareScheduleEvents(a.event, b.event);
  });
}
