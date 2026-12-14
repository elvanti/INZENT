// 일정 재료를 받을 기간과 엔진 입력. 내 페이지 요약과 일정 탭이 같은 기간을 써서 이번 달에는 요청이 하나로 합쳐진다.
import {
  CONSULT_STAGE_LABELS,
  SCHEDULE_DEFAULT_LEAD_DAYS,
  SCHEDULE_OVERDUE_LOOKBACK_DAYS,
  scheduleAddDays,
  scheduleMonthGridRange,
  type ScheduleSources,
} from '@inzent/shared';
import type { GetScheduleSourcesApiResponse } from '../api';

const MAX_LEAD = Math.max(...Object.values(SCHEDULE_DEFAULT_LEAD_DAYS));

/** 달력 칸과 고객터치(지난 상담 30일 ~ 최대 리드)를 한 번에 덮는 기간 */
export function scheduleSourceRange(year: number, month: number, today: string): { from: string; to: string } {
  const grid = scheduleMonthGridRange(year, month);
  return {
    from: [grid.from, scheduleAddDays(today, -SCHEDULE_OVERDUE_LOOKBACK_DAYS)].sort()[0]!,
    to: [grid.to, scheduleAddDays(today, MAX_LEAD)].sort()[1]!,
  };
}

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

/** 한 설계사의 재료만(대표·관리자는 조직 전체를 받는다) */
export function sourcesOfPlanner(d: GetScheduleSourcesApiResponse, userId: string): GetScheduleSourcesApiResponse {
  const customers = d.customers.filter((c) => c.ownerUserId === userId);
  const ids = new Set(customers.map((c) => c.id));
  return {
    customers,
    policies: d.policies.filter((p) => ids.has(p.customerId)),
    consultations: d.consultations.filter((c) => c.plannerUserId === userId),
  };
}
