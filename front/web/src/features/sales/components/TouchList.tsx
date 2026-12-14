import { Link } from 'react-router';
import { SCHEDULE_KIND_LABELS, formatTime12, type ScheduleEvent, type ScheduleTouch } from '@inzent/shared';
import { StatusBadge } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';

export function EventLine({ e }: { e: ScheduleEvent }) {
  return (
    <>
      <StatusBadge tone={e.kind === 'consultation' ? 'info' : 'neutral'}>{SCHEDULE_KIND_LABELS[e.kind]}</StatusBadge>{' '}
      {e.time ? `${formatTime12(e.time)} ` : ''}
      {e.customerId ? <Link to={`/customers/${e.customerId}`}>{e.customerName}</Link> : e.customerName} · {e.title}
      {e.detail ? ` · ${e.detail}` : ''}
    </>
  );
}

/** 오늘 기준 챙길 일(고객터치) 목록 */
export function TouchList({ touches }: { touches: readonly ScheduleTouch[] }) {
  if (touches.length === 0) return <p className={page.note}>가까운 일정이 없습니다.</p>;
  return (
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
  );
}
