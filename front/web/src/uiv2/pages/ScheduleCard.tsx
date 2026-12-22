import { useMemo, useState } from 'react';
import { CONSULT_STAGE_LABELS } from '@inzent/shared';
// sales feature 공개 면은 v1 내 페이지 화면까지 끌고 와서 생성 API 를 바로 쓴다
import { generatedApi } from '../../platform/api/generated';
import { ChevronLeftIcon, ChevronRightIcon } from '../ui/icons';
import s from './ScheduleCard.module.css';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });

/** 홈 오른쪽 날짜 고르기(1안): 이번 달 달력, 상담 일정이 있는 날은 점. 날을 고르면 그날 일정이 아래에 */
export function ScheduleCard() {
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [picked, setPicked] = useState(() => dayKey(today));
  // 서버는 날짜(YYYY-MM-DD)를 받고 to 는 그날까지 넣는다
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const res = generatedApi.useListConsultationsQuery({ from: dayKey(month), to: dayKey(last) });

  const byDay = useMemo(() => {
    const m = new Map<string, NonNullable<typeof res.data>['items']>();
    for (const c of res.data?.items ?? []) {
      if (c.status === 'canceled') continue;
      const k = dayKey(new Date(c.at));
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return m;
  }, [res.data]);

  // 달력 칸: 첫 주 앞 빈칸 + 그달 날짜
  const lead = month.getDay();
  const days = last.getDate();
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const list = (byDay.get(picked) ?? []).slice().sort((a, b) => a.at.localeCompare(b.at));
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  return (
    <section className={s.card} aria-labelledby="h-cal">
      <div className={s.head}>
        <h2 id="h-cal">
          {month.getFullYear()}년 {month.getMonth() + 1}월
        </h2>
        <button type="button" className={s.nav} onClick={() => move(-1)} aria-label="이전 달">
          <ChevronLeftIcon size={16} />
        </button>
        <button type="button" className={s.nav} onClick={() => move(1)} aria-label="다음 달">
          <ChevronRightIcon size={16} />
        </button>
      </div>
      <div className={s.grid} role="grid" aria-label="날짜 고르기">
        {WEEK.map((w) => (
          <span key={w} className={s.wd} role="columnheader">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={`e${i}`} />;
          const k = dayKey(new Date(month.getFullYear(), month.getMonth(), d));
          const n = byDay.get(k)?.length ?? 0;
          return (
            <button
              key={k}
              type="button"
              className={s.day}
              data-today={k === dayKey(today) ? '' : undefined}
              aria-pressed={k === picked}
              aria-label={`${month.getMonth() + 1}월 ${d}일${n ? `, 일정 ${n}건` : ''}`}
              onClick={() => setPicked(k)}
            >
              {d}
              {n > 0 && <span className={s.dot} />}
            </button>
          );
        })}
      </div>
      <ul className={s.list} aria-label="고른 날 일정">
        {list.slice(0, 3).map((c) => (
          <li key={c.id}>
            <a href="/my?tab=schedule">
              <span className={s.time}>{time.format(new Date(c.at))}</span>
              <span className={s.what}>
                {c.customerName} · {CONSULT_STAGE_LABELS[c.stage]}
              </span>
            </a>
          </li>
        ))}
        {list.length === 0 && (
          <li className={s.none}>{res.isError ? '일정을 불러오지 못했어요' : '이날은 일정이 없어요'}</li>
        )}
        {list.length > 3 && (
          <li>
            <a className={s.more} href="/my?tab=schedule">
              일정 {list.length - 3}건 더 보기
            </a>
          </li>
        )}
      </ul>
    </section>
  );
}
