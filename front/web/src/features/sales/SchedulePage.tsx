import { useState } from 'react';
import { Link } from 'react-router';
import {
  CONSULT_STAGE_LABELS,
  SCHEDULE_DEFAULT_LEAD_DAYS,
  SCHEDULE_KIND_LABELS,
  SCHEDULE_OVERDUE_LOOKBACK_DAYS,
  buildScheduleEvents,
  formatTime12,
  scheduleAddDays,
  scheduleMonthCalendar,
  scheduleMonthGridRange,
  scheduleShiftMonth,
  scheduleUpcomingTouches,
  type ScheduleEvent,
  type ScheduleSources,
} from '@inzent/shared';
import { Button, EmptyState, InlineNotice, PageHeader, Panel, StatusBadge } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useGetScheduleSourcesQuery, type GetScheduleSourcesApiResponse } from './api';
import styles from './components/sales.module.css';
import { todayKst } from './model/time';
import { errorOf } from '../../platform/api/errors';

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
const MAX_LEAD = Math.max(...Object.values(SCHEDULE_DEFAULT_LEAD_DAYS));

/** API 재료 → 엔진 입력(상담은 단계 이름을 붙인다) */
export function toScheduleSources(d: GetScheduleSourcesApiResponse): ScheduleSources {
  return {
    customers: d.customers,
    policies: d.policies,
    consultations: d.consultations.map((c) => ({
      id: c.id,
      tenantId: c.tenantId,
      plannerUserId: c.plannerUserId,
      customerId: c.customerId,
      customerName: c.customerName,
      phone: c.phone,
      stageLabel: CONSULT_STAGE_LABELS[c.stage],
      at: c.at,
      status: c.status,
      memo: c.memo,
    })),
  };
}

function EventLine({ e }: { e: ScheduleEvent }) {
  return (
    <>
      <StatusBadge tone={e.kind === 'consultation' ? 'info' : 'neutral'}>{SCHEDULE_KIND_LABELS[e.kind]}</StatusBadge>{' '}
      {e.time ? `${formatTime12(e.time)} ` : ''}
      {e.customerId ? <Link to={`/customers/${e.customerId}`}>{e.customerName}</Link> : e.customerName} · {e.title}
      {e.detail ? ` · ${e.detail}` : ''}
    </>
  );
}

/** 일정: 달력(상담·생일·보험 만기)과 오늘 기준 챙길 일(고객터치) */
export function SchedulePage() {
  const today = todayKst();
  const [view, setView] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }));
  const [picked, setPicked] = useState(today);
  const grid = scheduleMonthGridRange(view.year, view.month);
  // 달력 칸과 고객터치(지난 상담 30일 ~ 최대 리드)를 한 번에 덮는 기간
  const from = [grid.from, scheduleAddDays(today, -SCHEDULE_OVERDUE_LOOKBACK_DAYS)].sort()[0]!;
  const to = [grid.to, scheduleAddDays(today, MAX_LEAD)].sort()[1]!;
  const q = useGetScheduleSourcesQuery({ from, to });

  if (q.isError)
    return (
      <>
        <PageHeader title="일정" />
        <InlineNotice role="alert" tone="danger">
          {errorOf(q.error).message}
        </InlineNotice>
      </>
    );
  if (!q.currentData)
    return (
      <>
        <PageHeader title="일정" />
        <p role="status" className={page.note}>
          불러오는 중…
        </p>
      </>
    );

  const sources = toScheduleSources(q.currentData);
  const { events, unresolved } = buildScheduleEvents(sources, grid);
  const cal = scheduleMonthCalendar(view.year, view.month, events, today);
  const touches = scheduleUpcomingTouches(sources, today);
  const pickedEvents = events.filter((e) => e.date === picked);
  const move = (d: number) => setView((v) => scheduleShiftMonth(v.year, v.month, d));

  return (
    <>
      <PageHeader title="일정" />
      <div className={page.stack}>
        <Panel title="챙길 일">
          {touches.length === 0 ? (
            <p className={page.note}>가까운 일정이 없습니다.</p>
          ) : (
            <ul className={page.list} aria-label="챙길 일">
              {touches.map((t) => (
                <li key={t.event.id} className={page.row}>
                  <span>
                    <EventLine e={t.event} />
                  </span>
                  <StatusBadge tone={t.overdue ? 'warning' : t.dday === 0 ? 'success' : 'neutral'}>
                    {t.overdue ? `${t.ddayLabel} 완료 표시 누락` : t.ddayLabel}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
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
    </>
  );
}
