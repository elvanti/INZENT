import { consultationState, retentionRate, scheduleUpcomingTouches, sumMonth } from '@inzent/shared';
import { Button, InlineNotice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useGetPerformanceSourcesQuery, useGetScheduleSourcesQuery } from '../api';
import { targetOf, toEngineContracts } from '../model/performance';
import { scheduleSourceRange, sourcesOfPlanner, toScheduleSources } from '../model/schedule';
import { monthLabel, nowKst, todayKst, won } from '../model/time';
import { errorOf } from '../../../platform/api/errors';
import { useAppSelector } from '../../../state/store';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import { Stat, pct } from './Stat';
import { TouchList } from './TouchList';
import styles from './sales.module.css';

const TOP = 3;

/**
 * 내 페이지 머리: 이달 상담·실적·유지율 숫자와 챙길 일 앞 몇 건. 대표·관리자도 조직 전체가 아니라 본인 것만 센다.
 * 보조는 본인 기록이 없으므로 배정 설계사(서버가 보여 주는 전부)를 합친다.
 */
export function MySummary({ showTouches, onMore }: { showTouches: boolean; onMore: () => void }) {
  const userId = useAppSelector(selectSession).me?.user.id ?? '';
  const assistant = useAppSelector(selectActiveMembership)?.role === 'assistant';
  const today = todayKst();
  const now = nowKst();
  const ym = today.slice(0, 7);
  const schedule = useGetScheduleSourcesQuery(scheduleSourceRange(Number(ym.slice(0, 4)), Number(ym.slice(5)), today));
  const perf = useGetPerformanceSourcesQuery({ month: ym });

  const sources =
    schedule.currentData && (assistant ? schedule.currentData : sourcesOfPlanner(schedule.currentData, userId));
  const touches = sources ? scheduleUpcomingTouches(toScheduleSources(sources), today) : null;
  const states = sources?.consultations.filter((c) => c.at.startsWith(ym)).map((c) => consultationState(c, now));
  const count = (...of: string[]) => (states ? `${states.filter((s) => of.includes(s)).length}건` : '–');

  const perfData = perf.currentData;
  const contracts = perfData && toEngineContracts(perfData).filter((c) => assistant || c.plannerUserId === userId);
  const rate = perfData && !assistant ? targetOf(perfData, userId, ym).rate : null;
  const month = contracts && sumMonth(contracts, ym);
  const retention = (installment: 13 | 25) =>
    contracts ? pct(retentionRate(contracts, { asOf: ym, installment })) : '–';
  const error = schedule.error ?? perf.error;
  const title = assistant ? '담당 설계사 이달 요약' : '내 이달 요약';

  return (
    <div className={page.stack}>
      {error ? (
        <InlineNotice role="alert" tone="danger">
          {errorOf(error).message}
        </InlineNotice>
      ) : null}
      <h2 className={page.subtitle}>
        {title} · {monthLabel(ym)}
      </h2>
      <section className={styles.stats} aria-label={title}>
        <Stat label="예정 상담" value={count('upcoming', 'overdue')} />
        <Stat label="완료 상담" value={count('done')} />
        <Stat label="성립 계약" value={month ? `${month.completedCount}건` : '–'} />
        <Stat label="성립 월납보험료" value={month ? won(month.completedPremium) : '–'} />
        {assistant ? null : (
          <Stat label="목표 달성률" value={!perfData ? '–' : rate === null ? '목표 없음' : `${rate}%`} />
        )}
        <Stat label="13회차 유지율" value={retention(13)} />
        <Stat label="25회차 유지율" value={retention(25)} />
      </section>
      {showTouches && touches ? (
        <Panel
          title={`챙길 일 ${touches.length}건`}
          actions={
            touches.length > TOP ? (
              <Button variant="ghost" onClick={onMore}>
                모두 보기
              </Button>
            ) : undefined
          }
        >
          <TouchList touches={touches.slice(0, TOP)} />
        </Panel>
      ) : null}
    </div>
  );
}
