// 실적 대시보드에 쓸 숫자를 한 번에 만든다. 보는 사람의 범위(scope.ts) 안의 계약만 쓴다.
import { monthlyTrend, sumMonth, type MonthlyFigures } from './aggregate.js';
import { addMonths } from './months.js';
import { retentionRate, type RetentionResult } from './retention.js';
import { resolvePerformanceScope, type PerformanceScopeKind, type PerformanceViewer } from './scope.js';
import type { Member, PerformanceContract, PerformanceTarget, RecognitionBasis, Team, YearMonth } from './types.js';

/** 유지율 경고선(%). [제안] */
export const LOW_RETENTION_THRESHOLD = 80;

/** 대시보드 한 달치 계산이 보는 가장 이른 계약월까지의 거리(개월): 25회차(24) + 유지율 대상 기간(11) + 유예(1) */
const LOOKBACK_MONTHS = 36;

/**
 * 그달 대시보드(기본 옵션, 기준 = 계약일)에 쓰이는 계약일·예정일의 범위 [from, before). 서버가 이 밖의 계약을 보내지 않아도
 * 합계·전월 대비·추이·13·25회차 유지율이 같다.
 */
export function performanceWindow(month: YearMonth): { from: string; before: string } {
  return { from: `${addMonths(month, -LOOKBACK_MONTHS)}-01`, before: `${addMonths(month, 1)}-01` };
}

export interface PerformanceRow {
  /** planner userId 또는 teamId. */
  id: string;
  name: string;
  teamId: string | null;
  current: MonthlyFigures;
  previous: MonthlyFigures;
  /** 완료 월납보험료 전월 대비 차이(원). */
  premiumDelta: number;
  target: number | null;
  /** 완료 월납보험료 ÷ 목표 × 100(반올림). 목표가 없으면 null. */
  targetRate: number | null;
  retention13: RetentionResult;
  retention25: RetentionResult;
  /** 13회차 유지율이 경고선 아래면 true(대상이 없으면 false). */
  lowRetention: boolean;
  /** 비활성(퇴사) 구성원. */
  inactive?: boolean;
}

export interface PerformanceDashboard {
  scope: PerformanceScopeKind;
  month: YearMonth;
  basis: RecognitionBasis;
  total: Omit<PerformanceRow, 'id' | 'name' | 'teamId'>;
  /** 볼 수 있는 팀만. 팀 소속이 없는 설계사는 '팀 없음' 행으로 묶는다(id ''). */
  teams: PerformanceRow[];
  planners: PerformanceRow[];
  /** 최근 6개월 추이(조직·팀·본인 범위 합계). */
  trend: { month: YearMonth; figures: MonthlyFigures }[];
}

export interface DashboardOptions {
  month: YearMonth;
  basis?: RecognitionBasis;
  targets?: readonly PerformanceTarget[];
  /** 비활성 구성원 행을 넣을지. 기본 false(합계에는 항상 들어간다). */
  includeInactive?: boolean;
  trendMonths?: number;
  lowRetentionThreshold?: number;
}

const rate = (num: number, den: number | null) => (den === null || den === 0 ? null : Math.round((num / den) * 100));

function row(
  id: string,
  name: string,
  teamId: string | null,
  contracts: readonly PerformanceContract[],
  target: number | null,
  opts: Required<Pick<DashboardOptions, 'month' | 'basis' | 'lowRetentionThreshold'>>,
): PerformanceRow {
  const current = sumMonth(contracts, opts.month, opts.basis);
  const previous = sumMonth(contracts, addMonths(opts.month, -1), opts.basis);
  const retention13 = retentionRate(contracts, { asOf: opts.month, installment: 13 });
  const retention25 = retentionRate(contracts, { asOf: opts.month, installment: 25 });
  return {
    id,
    name,
    teamId,
    current,
    previous,
    premiumDelta: current.completedPremium - previous.completedPremium,
    target,
    targetRate: rate(current.completedPremium, target),
    retention13,
    retention25,
    lowRetention: retention13.rate !== null && retention13.rate < opts.lowRetentionThreshold,
  };
}

export function buildPerformanceDashboard(
  viewer: PerformanceViewer,
  data: { members: readonly Member[]; teams: readonly Team[]; contracts: readonly PerformanceContract[] },
  options: DashboardOptions,
): PerformanceDashboard {
  const scope = resolvePerformanceScope(viewer, data.members, data.teams);
  const opts = {
    month: options.month,
    basis: options.basis ?? 'contract',
    lowRetentionThreshold: options.lowRetentionThreshold ?? LOW_RETENTION_THRESHOLD,
  } as const;
  const targets = (options.targets ?? []).filter((t) => t.month === options.month);
  const findTarget = (pred: (t: PerformanceTarget) => boolean) => targets.find(pred)?.premium ?? null;

  const visible = data.contracts.filter((c) => c.tenantId === viewer.tenantId && scope.plannerIds.has(c.plannerUserId));
  const byPlanner = new Map<string, PerformanceContract[]>();
  for (const c of visible) {
    const g = byPlanner.get(c.plannerUserId);
    if (g) g.push(c);
    else byPlanner.set(c.plannerUserId, [c]);
  }
  const memberById = new Map(data.members.filter((m) => m.tenantId === viewer.tenantId).map((m) => [m.userId, m]));

  const planners: PerformanceRow[] = [];
  for (const id of scope.plannerIds) {
    const m = memberById.get(id);
    if (!m) continue;
    if (!m.active && !options.includeInactive) continue;
    // owner·admin 은 직접 계약이 있을 때만 행을 둔다(대표가 영업도 하는 경우).
    if (m.role !== 'planner' && !byPlanner.has(id)) continue;
    const r = row(
      id,
      m.name,
      m.teamId,
      byPlanner.get(id) ?? [],
      findTarget((t) => t.userId === id),
      opts,
    );
    if (!m.active) r.inactive = true;
    planners.push(r);
  }
  planners.sort(
    (a, b) => b.current.completedPremium - a.current.completedPremium || a.name.localeCompare(b.name, 'ko'),
  );

  const teams: PerformanceRow[] = [];
  if (scope.kind === 'organization' || scope.kind === 'team') {
    const teamOf = (c: PerformanceContract) => memberById.get(c.plannerUserId)?.teamId ?? null;
    for (const t of data.teams) {
      if (!scope.teamIds.has(t.id)) continue;
      const cs = visible.filter((c) => teamOf(c) === t.id);
      teams.push(
        row(
          t.id,
          t.name,
          t.id,
          cs,
          findTarget((x) => x.teamId === t.id),
          opts,
        ),
      );
    }
    if (scope.kind === 'organization') {
      const noTeam = visible.filter((c) => teamOf(c) === null);
      if (noTeam.length > 0) teams.push(row('', '팀 없음', null, noTeam, null, opts));
    }
  }

  const orgTarget =
    scope.kind === 'organization' ? findTarget((t) => t.userId === undefined && t.teamId === undefined) : null;
  const totalRow = row('', '', null, visible, orgTarget, opts);
  const total: PerformanceDashboard['total'] = {
    current: totalRow.current,
    previous: totalRow.previous,
    premiumDelta: totalRow.premiumDelta,
    target: totalRow.target,
    targetRate: totalRow.targetRate,
    retention13: totalRow.retention13,
    retention25: totalRow.retention25,
    lowRetention: totalRow.lowRetention,
  };

  return {
    scope: scope.kind,
    month: options.month,
    basis: opts.basis,
    total,
    teams,
    planners,
    trend: monthlyTrend(visible, options.month, options.trendMonths ?? 6, opts.basis),
  };
}
