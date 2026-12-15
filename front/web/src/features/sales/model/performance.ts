import { sumMonth, type PerformanceContract } from '@inzent/shared';
import type { GetPerformanceSourcesApiResponse } from '../api';

/** 증권 유지 상태(0078) */
export const KEEP_STATUS_LABELS = { in_force: '유지', lapsed: '실효', terminated: '해지' } as const;

/** API 신규 계약(증권) → 엔진 입력. 납입을 추적하지 않으므로 회차·첫 납입일은 없다 */
export const toEngineContracts = (d: GetPerformanceSourcesApiResponse): PerformanceContract[] =>
  d.contracts.map((c) => ({
    id: c.id,
    tenantId: c.tenantId,
    plannerUserId: c.plannerUserId,
    status: c.status,
    monthlyPremium: c.monthlyPremium,
    expectedDate: null,
    contractDate: c.contractDate,
    firstPaidDate: null,
    paidInstallments: 0,
    insurerName: c.insurerName ?? undefined,
    productName: c.productName,
  }));

/** 한 사람의 그달 목표와 달성률(%). 목표를 안 정했으면 둘 다 null */
export function targetOf(d: GetPerformanceSourcesApiResponse, userId: string, month: string) {
  const target = d.targets.find((t) => t.userId === userId && t.month === month)?.premium ?? null;
  const mine = toEngineContracts(d).filter((c) => c.plannerUserId === userId);
  const rate = target === null ? null : Math.round((sumMonth(mine, month).completedPremium / target) * 100);
  return { target, rate };
}

type Team = NonNullable<GetPerformanceSourcesApiResponse['team']>;
export interface TeamFigures {
  count: number;
  premium: number;
  lostCount: number;
  /** 월납보험료 전월 대비(원) */
  premiumDelta: number;
}

const figures = (rows: Team['rows'], month: string, prev: string): TeamFigures => {
  const cur = rows.filter((r) => r.month === month);
  const sum = (rs: Team['rows']) => rs.reduce((s, r) => s + r.premium, 0);
  return {
    count: cur.reduce((s, r) => s + r.count, 0),
    premium: sum(cur),
    lostCount: cur.reduce((s, r) => s + r.lostCount, 0),
    premiumDelta: sum(cur) - sum(rows.filter((r) => r.month === prev)),
  };
};

/**
 * 내 팀 실적(0078): 팀 합계와, 팀장이면 팀원별 줄. 팀원 줄은 실적이 없어도 그 팀 설계사 모두를 이름순으로 둔다.
 * prev 는 전달(YYYY-MM)이다.
 */
export function teamSummary(
  team: Team,
  members: GetPerformanceSourcesApiResponse['members'],
  month: string,
  prev: string,
) {
  const sellers = members.filter(
    (m) => m.teamId === team.id && m.role !== 'assistant' && (m.active || team.rows.some((r) => r.userId === m.userId)),
  );
  return {
    total: figures(team.rows, month, prev),
    rows: team.lead
      ? sellers.map((m) => ({
          userId: m.userId,
          name: m.name,
          inactive: !m.active,
          ...figures(
            team.rows.filter((r) => r.userId === m.userId),
            month,
            prev,
          ),
        }))
      : [],
  };
}
