import { useState } from 'react';
import {
  SCHEDULE_KIND_LABELS,
  buildScheduleEvents,
  scheduleMonthCalendar,
  scheduleMonthGridRange,
  scheduleShiftMonth,
  scheduleUpcomingTouches,
} from '@inzent/shared';
import { Button, EmptyState, InlineNotice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useGetScheduleSourcesQuery } from '../api';
import { scheduleSourceRange, toScheduleSources } from '../model/schedule';
import { todayKst } from '../model/time';
import { errorOf } from '../../../platform/api/errors';
import { EventLine, TouchList } from './TouchList';
import styles from './sales.module.css';

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
/** 일정: 달력(상담·생일·보험 만기)과 오늘 기준 챙길 일(고객터치) */
export function ScheduleTab() {
  const today = todayKst();
  const [view, setView] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }));
  const [picked, setPicked] = useState(today);
  const grid = scheduleMonthGridRange(view.year, view.month);
  const q = useGetScheduleSourcesQuery(scheduleSourceRange(view.year, view.month, today));

  if (q.isError)
    return (
      <InlineNotice role="alert" tone="danger">
        {errorOf(q.error).message}
      </InlineNotice>
    );
  if (!q.currentData)
    return (
      <p role="status" className={page.note}>
        불러오는 중…
      </p>
    );

  const sources = toScheduleSources(q.currentData);
  const { events, unresolved } = buildScheduleEvents(sources, grid);
  const cal = scheduleMonthCalendar(view.year, view.month, events, today);
  const touches = scheduleUpcomingTouches(sources, today);
  const pickedEvents = events.filter((e) => e.date === picked);
  const move = (d: number) => setView((v) => scheduleShiftMonth(v.year, v.month, d));

  return (
    <div className={page.stack}>
      <Panel title="챙길 일">
        <TouchList touches={touches} />
      </Panel>

      <Panel title="달력">
        <div className={styles.toolbar}>
          <Button variant="secondary" onClick={() => move(-1)} aria-label="이전 달">
            ‹
          </Button>
          <span className={styles.month} aria-live="polite">
            {view.year}년 {view.month}월
          </span>
          <Button variant="secondary" onClick={() => move(1)} aria-label="다음 달">
            ›
          </Button>
        </div>
        <table className={styles.calendar} aria-label={`${view.year}년 ${view.month}월 달력`}>
          <thead>
            <tr>
              {WEEKDAYS.map((w) => (
                <th key={w}>{w}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cal.weeks.map((week) => (
              <tr key={week[0]!.date}>
                {week.map((d) => (
                  <td
                    key={d.date}
                    data-out={d.inMonth ? undefined : ''}
                    data-today={d.isToday ? '' : undefined}
                    data-picked={d.date === picked ? '' : undefined}
                  >
                    <button
                      type="button"
                      className={styles.dayButton}
                      onClick={() => setPicked(d.date)}
                      aria-label={`${d.date} 일정 ${d.events.length}건`}
                    >
                      <span>{d.day}</span>
                      {d.events.slice(0, 2).map((e) => (
                        <span key={e.id} className={styles.dayEvent}>
                          {e.customerName} {SCHEDULE_KIND_LABELS[e.kind]}
                        </span>
                      ))}
                      {d.events.length > 2 ? <span className={styles.dayEvent}>+{d.events.length - 2}</span> : null}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel title={`${picked} 일정`}>
        {pickedEvents.length === 0 ? (
          <EmptyState title="이 날 일정이 없습니다." />
        ) : (
          <ul className={page.list} aria-label="고른 날 일정">
            {pickedEvents.map((e) => (
              <li key={e.id} className={page.row}>
                <span>
                  <EventLine e={e} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {unresolved.length > 0 ? (
        <p className={page.hint}>
          날짜를 정하지 못한 일정 {unresolved.length}건(생년월일·만기 표기를 확인해 주세요):{' '}
          {unresolved
            .slice(0, 5)
            .map((u) => u.customerName)
            .join(', ')}
        </p>
      ) : null}
    </div>
  );
}
