import { useMemo, useState } from 'react';
import { CONSULT_STAGE_LABELS, CONSULT_STATE_LABELS, consultationState, type ConsultState } from '@inzent/shared';
// sales feature 공개 면은 v1 화면까지 끌고 와서 생성 API 를 바로 쓴다
import { generatedApi } from '../../platform/api/generated';
import { ChevronRightIcon, PlusIcon } from '../ui/icons';
import { EmptyRow, LinkButton, MonthNav, PageHead, Segment } from '../ui/kit';
import s from './SchedulePage.module.css';

type Filter = 'scheduled' | 'done' | 'all';
const FILTERS = [
  { value: 'scheduled', label: '예정' },
  { value: 'done', label: '완료' },
  { value: 'all', label: '전체' },
] as const;
const TONE: Record<ConsultState, string> = { upcoming: 'info', overdue: 'warning', done: 'success', canceled: 'muted' };
// 상담 시각은 한국 시각(LocalDateTime)이라 비교도 한국 시각으로
const nowKst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16);
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
// 일정 고치기·새 일정은 아직 v1 화면에서 한다
const V1 = '/my?tab=schedule';

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });

/** 일정 탭: 한 달 상담 일정을 날짜별로 묶어 보여 준다 */
export function SchedulePage() {
  const now = new Date();
  const today = dayKey(now);
  const nowAt = nowKst();
  const [month, setMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [filter, setFilter] = useState<Filter>('scheduled');
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  // 서버는 날짜(YYYY-MM-DD)를 받고 to 는 그날까지 넣는다
  const res = generatedApi.useListConsultationsQuery({ from: dayKey(month), to: dayKey(last) });
  const items = res.data?.items ?? [];

  const groups = useMemo(() => {
    const m = new Map<string, typeof items>();
    const shown = items
      .filter((c) => (filter === 'all' ? true : c.status === filter))
      .slice()
      .sort((a, b) => a.at.localeCompare(b.at));
    for (const c of shown) {
      const k = dayKey(new Date(c.at));
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()];
  }, [items, filter]);

  const open = items.filter((c) => c.status === 'scheduled').length;
  const done = items.filter((c) => c.status === 'done').length;

  return (
    <>
      <PageHead title="일정" sub={`${month.getMonth() + 1}월 예정 ${open}건 · 완료 ${done}건`}>
        <LinkButton href={V1} icon={<PlusIcon size={18} />}>
          새 일정
        </LinkButton>
      </PageHead>

      <div className={s.tools}>
        <MonthNav month={month} onMonth={setMonth} />
        <Segment label="일정 상태" value={filter} options={FILTERS} onChange={setFilter} />
      </div>

      {res.isLoading ? (
        <ul className={s.days}>
          <EmptyRow>불러오는 중이에요</EmptyRow>
        </ul>
      ) : res.isError ? (
        <ul className={s.days}>
          <EmptyRow>일정을 불러오지 못했어요</EmptyRow>
        </ul>
      ) : groups.length === 0 ? (
        <ul className={s.days}>
          <EmptyRow>
            이달에는 {filter === 'done' ? '완료한' : filter === 'scheduled' ? '예정된' : ''} 일정이 없어요
          </EmptyRow>
        </ul>
      ) : (
        <ol className={s.days}>
          {groups.map(([k, list]) => {
            const d = new Date(`${k}T00:00`);
            return (
              <li key={k} className={s.day}>
                <div
                  className={s.date}
                  data-today={k === today ? '' : undefined}
                  data-sun={d.getDay() === 0 ? '' : undefined}
                >
                  <b>{d.getDate()}</b>
                  <span>{k === today ? '오늘' : WEEK[d.getDay()]}</span>
                </div>
                <ul className={s.rows}>
                  {list.map((c) => (
                    <li key={c.id}>
                      <a className={s.row} href={V1} data-status={c.status}>
                        <span className={s.time}>{time.format(new Date(c.at))}</span>
                        <span className={s.who}>
                          <b>{c.customerName}</b>
                          <small>{CONSULT_STAGE_LABELS[c.stage]}</small>
                        </span>
                        <span className={s.place}>{[c.placeAddress, c.placeDetail].filter(Boolean).join(' ')}</span>
                        <span className={s.badge} data-tone={TONE[consultationState(c, nowAt)]}>
                          {CONSULT_STATE_LABELS[consultationState(c, nowAt)]}
                        </span>
                        <ChevronRightIcon size={16} className={s.chev} />
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
