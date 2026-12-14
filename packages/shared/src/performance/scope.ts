// 누가 누구의 실적을 보는가. [제안] 역할별 권한 매트릭스는 TASK-013 에서 정한다.
// - owner·admin: 조직 전체
// - 팀장(Team.leaderUserId 인 planner): 자기 팀 + 본인
// - planner: 본인
// - assistant: 배정된 planner
// 다른 테넌트는 항상 볼 수 없다. 최종 강제는 DB RLS 가 한다.
import type { TenantRole } from '../roles.js';
import type { Member, Team } from './types.js';

export interface PerformanceViewer {
  tenantId: string;
  userId: string;
  role: TenantRole;
  assignedPlannerIds?: readonly string[];
}

export type PerformanceScopeKind = 'organization' | 'team' | 'self' | 'assigned' | 'none';

export interface PerformanceScope {
  kind: PerformanceScopeKind;
  /** 볼 수 있는 planner userId. */
  plannerIds: Set<string>;
  /** 볼 수 있는 팀(팀 합계를 보여 줄 수 있는 팀). */
  teamIds: Set<string>;
}

export function resolvePerformanceScope(
  viewer: PerformanceViewer,
  members: readonly Member[],
  teams: readonly Team[],
): PerformanceScope {
  const own = members.filter((m) => m.tenantId === viewer.tenantId);
  const ownTeams = teams.filter((t) => t.tenantId === viewer.tenantId);
  // 팀장(team_lead, 0057)도 자기 계약을 파는 설계사다
  const planners = own.filter(
    (m) => m.role === 'planner' || m.role === 'team_lead' || m.role === 'owner' || m.role === 'admin',
  );

  if (viewer.role === 'owner' || viewer.role === 'admin') {
    return {
      kind: 'organization',
      plannerIds: new Set(planners.map((m) => m.userId)),
      teamIds: new Set(ownTeams.map((t) => t.id)),
    };
  }
  if (viewer.role === 'planner' || viewer.role === 'team_lead') {
    const led = ownTeams.filter((t) => t.leaderUserId === viewer.userId).map((t) => t.id);
    const ids = new Set([viewer.userId]);
    for (const m of planners) if (m.teamId !== null && led.includes(m.teamId)) ids.add(m.userId);
    return { kind: led.length > 0 ? 'team' : 'self', plannerIds: ids, teamIds: new Set(led) };
  }
  if (viewer.role === 'assistant') {
    const assigned = new Set(viewer.assignedPlannerIds ?? []);
    const ids = new Set(planners.filter((m) => assigned.has(m.userId)).map((m) => m.userId));
    return { kind: ids.size > 0 ? 'assigned' : 'none', plannerIds: ids, teamIds: new Set() };
  }
  return { kind: 'none', plannerIds: new Set(), teamIds: new Set() };
}
