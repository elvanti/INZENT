import { describe, expect, it } from 'vitest';
import {
  addMonths,
  buildPerformanceDashboard,
  monthlyTrend,
  monthsBetween,
  performanceWindow,
  recognitionMonth,
  resolvePerformanceScope,
  retentionRate,
  sumMonth,
  toYearMonth,
  type Member,
  type PerformanceContract,
  type PerformanceViewer,
  type Team,
} from '../src/index.js';

const T1 = 'tenant-1';

const teams: Team[] = [
  { id: 'tA', tenantId: T1, name: '1팀', leaderUserId: 'p1' },
  { id: 'tB', tenantId: T1, name: '2팀', leaderUserId: null },
  { id: 'tX', tenantId: 'tenant-2', name: '남의팀', leaderUserId: null },
];

const member = (userId: string, name: string, role: Member['role'], teamId: string | null, active = true): Member => ({
  userId,
  tenantId: T1,
  name,
  role,
  teamId,
  active,
});

const members: Member[] = [
  member('boss', '대표', 'owner', null),
  member('p1', '김팀장', 'planner', 'tA'),
  member('p2', '이설계', 'planner', 'tA'),
  member('p3', '박설계', 'planner', 'tB'),
  member('p4', '최무소속', 'planner', null),
  member('p5', '정퇴사', 'planner', 'tB', false),
  member('as', '보조', 'assistant', 'tA'),
];

let seq = 0;
function contract(over: Partial<PerformanceContract> & Pick<PerformanceContract, 'plannerUserId'>): PerformanceContract {
  seq += 1;
  return {
    id: `k${seq}`,
    tenantId: T1,
    status: 'in_force',
    monthlyPremium: 100_000,
    expectedDate: null,
    contractDate: '2026-11-05',
    firstPaidDate: null,
    paidInstallments: 1,
    ...over,
  };
}

describe('월 계산', () => {
  it('toYearMonth·addMonths·monthsBetween', () => {
    expect(toYearMonth('2026-11-17')).toBe('2026-11');
    expect(toYearMonth('2026-13-01')).toBeNull();
    expect(toYearMonth(null)).toBeNull();
    expect(addMonths('2026-11', 2)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthsBetween('2025-11', '2026-11')).toBe(12);
  });
});

describe('보는 범위(scope)', () => {
  const v = (userId: string, role: PerformanceViewer['role'], extra: Partial<PerformanceViewer> = {}) => ({
    tenantId: T1,
    userId,
    role,
    ...extra,
  });

  it('대표는 조직 전체(다른 테넌트 팀 제외)', () => {
    const s = resolvePerformanceScope(v('boss', 'owner'), members, teams);
    expect(s.kind).toBe('organization');
    expect([...s.teamIds]).toEqual(['tA', 'tB']);
    expect(s.plannerIds.has('p4')).toBe(true);
    expect(s.plannerIds.has('as')).toBe(false);
  });

  it('팀장은 자기 팀, 일반 설계사는 본인', () => {
    const lead = resolvePerformanceScope(v('p1', 'planner'), members, teams);
    expect(lead.kind).toBe('team');
    expect([...lead.plannerIds].sort()).toEqual(['p1', 'p2']);
    const solo = resolvePerformanceScope(v('p3', 'planner'), members, teams);
    expect(solo.kind).toBe('self');
    expect([...solo.plannerIds]).toEqual(['p3']);
  });

  it('팀장 역할(team_lead, 0057)도 자기 팀을 보고, 대표 화면에서 실적 설계사로 잡힌다', () => {
    const withLead = members.map((m) => (m.userId === 'p1' ? { ...m, role: 'team_lead' as const } : m));
    const lead = resolvePerformanceScope(v('p1', 'team_lead'), withLead, teams);
    expect(lead.kind).toBe('team');
    expect([...lead.plannerIds].sort()).toEqual(['p1', 'p2']);
    expect(resolvePerformanceScope(v('boss', 'owner'), withLead, teams).plannerIds.has('p1')).toBe(true);
  });

  it('assistant 는 배정된 설계사만, 없으면 none', () => {
    expect([...resolvePerformanceScope(v('as', 'assistant', { assignedPlannerIds: ['p2'] }), members, teams).plannerIds]).toEqual(['p2']);
    expect(resolvePerformanceScope(v('as', 'assistant'), members, teams).kind).toBe('none');
  });
});

describe('월 실적(aggregate)', () => {
  const cs = [
    contract({ plannerUserId: 'p1', status: 'planned', contractDate: null, expectedDate: '2026-11-20', monthlyPremium: 30_000 }),
    contract({ plannerUserId: 'p1', status: 'dropped', contractDate: null, expectedDate: '2026-11-03' }),
    contract({ plannerUserId: 'p1', monthlyPremium: 50_000 }),
    contract({ plannerUserId: 'p1', status: 'terminated', monthlyPremium: 20_000 }),
    contract({ plannerUserId: 'p1', contractDate: '2026-10-28', firstPaidDate: '2026-11-02', monthlyPremium: 70_000 }),
  ];

  it('예정·완료·이탈, 계약일 기준', () => {
    expect(sumMonth(cs, '2026-11')).toEqual({
      plannedCount: 1,
      plannedPremium: 30_000,
      completedCount: 2,
      completedPremium: 70_000,
      lostCount: 1,
      lostPremium: 20_000,
    });
  });

  it('첫 납입일 기준이면 10월 계약이 11월 실적', () => {
    expect(sumMonth(cs, '2026-11', 'firstPayment').completedPremium).toBe(140_000);
    expect(recognitionMonth(cs[2]!, 'firstPayment')).toBe('2026-11'); // 첫 납입일 없으면 계약일
  });

  it('추이는 오래된 달이 앞', () => {
    const t = monthlyTrend(cs, '2026-11', 3);
    expect(t.map((x) => x.month)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(t[1]!.figures.completedPremium).toBe(70_000);
  });
});

describe('유지율(retention)', () => {
  // 기준월 2026-11, 유예 1개월 → 13회차 납입 달이 2025-11 ~ 2026-10 인 계약(= 계약월 2024-11 ~ 2025-10)이 대상.
  const cs = [
    contract({ plannerUserId: 'p1', contractDate: '2025-01-10', paidInstallments: 13, monthlyPremium: 100_000 }),
    contract({ plannerUserId: 'p1', contractDate: '2025-06-10', paidInstallments: 5, status: 'terminated', monthlyPremium: 50_000 }),
    contract({ plannerUserId: 'p1', contractDate: '2025-11-10', paidInstallments: 12, monthlyPremium: 999_000 }),
    contract({ plannerUserId: 'p1', contractDate: '2024-10-10', paidInstallments: 2, monthlyPremium: 999_000 }),
    contract({ plannerUserId: 'p1', status: 'planned', contractDate: '2025-03-01', paidInstallments: 0 }),
  ];

  it('13회차 보험료 기준', () => {
    const r = retentionRate(cs, { asOf: '2026-11' });
    expect(r).toMatchObject({
      installment: 13,
      eligibleCount: 2,
      retainedCount: 1,
      eligiblePremium: 150_000,
      retainedPremium: 100_000,
      rate: 66.7,
    });
  });

  it('건수 기준, 유예 0', () => {
    expect(retentionRate(cs, { asOf: '2026-11', basis: 'count' }).rate).toBe(50);
    // 유예 0 이면 2025-11 계약(13회차 = 2026-11)도 대상에 들어오고, 12회만 냈으니 미유지.
    expect(retentionRate(cs, { asOf: '2026-11', graceMonths: 0 })).toMatchObject({ eligibleCount: 3, retainedCount: 1 });
    // 대상 기간 1개월이면 그 계약 하나만.
    expect(retentionRate(cs, { asOf: '2026-11', graceMonths: 0, windowMonths: 1 }).eligibleCount).toBe(1);
  });

  it('대상이 없으면 rate null', () => {
    expect(retentionRate([], { asOf: '2026-11' }).rate).toBeNull();
  });
});

describe('대시보드', () => {
  const contracts = [
    contract({ plannerUserId: 'p1', monthlyPremium: 200_000 }),
    contract({ plannerUserId: 'p1', contractDate: '2026-10-05', monthlyPremium: 50_000 }),
    contract({ plannerUserId: 'p2', monthlyPremium: 100_000 }),
    contract({ plannerUserId: 'p3', monthlyPremium: 80_000 }),
    contract({ plannerUserId: 'p4', monthlyPremium: 10_000 }),
    contract({ plannerUserId: 'p5', monthlyPremium: 40_000 }),
    contract({ plannerUserId: 'p2', status: 'planned', contractDate: null, expectedDate: '2026-11-25', monthlyPremium: 60_000 }),
    // 유지율 낮은 p3: 13회차 대상인데 3회만 냄
    contract({ plannerUserId: 'p3', contractDate: '2025-03-01', paidInstallments: 3, status: 'lapsed' }),
    { ...contract({ plannerUserId: 'p1', monthlyPremium: 9_999_999 }), tenantId: 'tenant-2' },
  ];
  const data = { members, teams, contracts };
  const targets = [
    { month: '2026-11', premium: 1_000_000 },
    { month: '2026-11', teamId: 'tA', premium: 400_000 },
    { month: '2026-11', userId: 'p1', premium: 250_000 },
    { month: '2026-10', userId: 'p1', premium: 1 },
  ];

  it('대표: 조직 합계·목표·팀(팀 없음 포함)·설계사 순위', () => {
    const d = buildPerformanceDashboard({ tenantId: T1, userId: 'boss', role: 'owner' }, data, { month: '2026-11', targets });
    expect(d.scope).toBe('organization');
    expect(d.total.current.completedPremium).toBe(430_000);
    expect(d.total.current.plannedPremium).toBe(60_000);
    expect(d.total.previous.completedPremium).toBe(50_000);
    expect(d.total.premiumDelta).toBe(380_000);
    expect(d.total.targetRate).toBe(43);

    expect(d.teams.map((t) => [t.name, t.current.completedPremium, t.targetRate])).toEqual([
      ['1팀', 300_000, 75],
      ['2팀', 120_000, null],
      ['팀 없음', 10_000, null],
    ]);
    // 퇴사자는 행에서 빠지고 합계·팀에는 남는다
    expect(d.planners.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(d.planners[0]!.targetRate).toBe(80);
    const p3 = d.planners.find((p) => p.id === 'p3')!;
    expect(p3.retention13.rate).toBe(0);
    expect(p3.lowRetention).toBe(true);
    expect(d.planners.find((p) => p.id === 'p1')!.lowRetention).toBe(false);
    expect(d.trend).toHaveLength(6);
  });

  it('대표도 직접 계약이 있으면 설계사 행에 나온다', () => {
    const d = buildPerformanceDashboard(
      { tenantId: T1, userId: 'boss', role: 'owner' },
      { ...data, contracts: [...contracts, contract({ plannerUserId: 'boss', monthlyPremium: 5_000 })] },
      { month: '2026-11' },
    );
    expect(d.planners.map((p) => p.id)).toContain('boss');
  });

  it('퇴사자 포함 옵션', () => {
    const d = buildPerformanceDashboard({ tenantId: T1, userId: 'boss', role: 'admin' }, data, {
      month: '2026-11',
      includeInactive: true,
    });
    expect(d.planners.find((p) => p.id === 'p5')?.inactive).toBe(true);
  });

  it('팀장: 자기 팀만, 조직 목표 없음', () => {
    const d = buildPerformanceDashboard({ tenantId: T1, userId: 'p1', role: 'planner' }, data, { month: '2026-11', targets });
    expect(d.scope).toBe('team');
    expect(d.total.current.completedPremium).toBe(300_000);
    expect(d.total.target).toBeNull();
    expect(d.teams.map((t) => t.id)).toEqual(['tA']);
    expect(d.planners.map((p) => p.id)).toEqual(['p1', 'p2']);
  });

  it('일반 설계사: 본인만, 팀 행 없음', () => {
    const d = buildPerformanceDashboard({ tenantId: T1, userId: 'p4', role: 'planner' }, data, { month: '2026-11' });
    expect(d.scope).toBe('self');
    expect(d.teams).toEqual([]);
    expect(d.planners.map((p) => p.id)).toEqual(['p4']);
    expect(d.total.current.completedPremium).toBe(10_000);
  });

  it('범위 없음: 0', () => {
    const d = buildPerformanceDashboard({ tenantId: T1, userId: 'as', role: 'assistant' }, data, { month: '2026-11' });
    expect(d.scope).toBe('none');
    expect(d.planners).toEqual([]);
    expect(d.total.current.completedCount).toBe(0);
  });
});

describe('performanceWindow', () => {
  it('범위 밖 계약을 빼도 그달 대시보드가 같다(계약월 6년치 × 상태)', () => {
    const month = '2026-11';
    const all = Array.from({ length: 72 }, (_, i) => addMonths('2021-03', i)).flatMap((ym, i) =>
      (['in_force', 'lapsed', 'planned'] as const).map((status, j) =>
        contract({
          id: `${ym}-${status}`,
          plannerUserId: 'p1',
          status,
          monthlyPremium: 1_000 * (i + 1) + j,
          contractDate: status === 'planned' ? null : `${ym}-28`,
          expectedDate: status === 'planned' ? `${ym}-28` : null,
          paidInstallments: (i * 7) % 40,
        }),
      ),
    );
    const { from, before } = performanceWindow(month);
    const kept = all.filter((c) => (c.contractDate ?? c.expectedDate)! >= from && (c.contractDate ?? c.expectedDate)! < before);
    expect(kept.length).toBeLessThan(all.length);
    const board = (contracts: PerformanceContract[]) =>
      buildPerformanceDashboard({ tenantId: T1, userId: 'boss', role: 'owner' }, { members, teams, contracts }, { month });
    expect(board(kept)).toEqual(board(all));
    expect(board(all).total.retention25.eligibleCount).toBe(24);
    // 한 달이라도 더 좁히면 25회차 유지율이 달라진다
    const tooNarrow = kept.filter((c) => (c.contractDate ?? c.expectedDate)! >= `${addMonths(from.slice(0, 7), 1)}-01`);
    expect(board(tooNarrow).total.retention25).not.toEqual(board(all).total.retention25);
  });
});
