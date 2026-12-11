// 조직 관리 화면의 순수 로직: 조직도 트리, 상위자 후보, 승인으로 줄 수 있는 역할, 일괄 처리 묶음.
import { buildOrgChart, canApprove, parentIndex, wouldCreateCycle, type Actor, type OrgNode } from '@inzent/shared';
import type { TenantRole } from '../../../platform/api/auth';
import type { GetOrgChartApiResponse } from '../../../platform/api/generated';

export type Chart = GetOrgChartApiResponse;
export type ChartMember = Chart['members'][number];
export type ChartTeam = Chart['teams'][number];

export interface ChartNode {
  member: ChartMember;
  teamName: string | null;
  children: ChartNode[];
}

/** 서버 일괄 승인·거절 한 번의 최대 건수(API BULK_MAX 와 같다) */
export const BULK_MAX = 100;

const ROLE_ORDER: Record<TenantRole, number> = { owner: 0, admin: 1, team_lead: 2, planner: 3, assistant: 4 };

/** 형제는 직책 순 → 이름 순 */
const byRoleThenName = (a: ChartMember, b: ChartMember) =>
  ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name, 'ko');

export function chartTree(chart: Chart): ChartNode[] {
  const sorted = [...chart.members].sort(byRoleThenName);
  const byId = new Map(sorted.map((m) => [m.userId, m]));
  const teamName = new Map(chart.teams.map((t) => [t.id, t.name]));
  const view = (n: OrgNode): ChartNode => {
    const member = byId.get(n.userId)!;
    return {
      member,
      teamName: member.teamId ? (teamName.get(member.teamId) ?? null) : null,
      children: n.children.map(view),
    };
  };
  return buildOrgChart(sorted).map(view);
}

/** userId 의 상위자로 고를 수 있는 사람: 본인과 본인 아래(순환)를 뺀 구성원 */
export function parentCandidates(chart: Chart, userId: string): ChartMember[] {
  const parents = parentIndex(chart.members);
  return [...chart.members]
    .filter((m) => m.userId !== userId && !wouldCreateCycle(parents, userId, m.userId))
    .sort(byRoleThenName);
}

export const ledTeamOf = (chart: Chart | undefined, userId: string): string | null =>
  chart?.teams.find((t) => t.leaderUserId === userId)?.id ?? null;

export const teamMemberCount = (chart: Chart, teamId: string) =>
  chart.members.filter((m) => m.teamId === teamId).length;

/** 승인으로 줄 수 있는 역할(대표는 임명, 팀장은 팀장 임명으로만). 팀장은 자기 팀 기준으로 본다 */
export function grantableRoles(actor: Actor): ('admin' | 'planner' | 'assistant')[] {
  const team = actor.ledTeamId;
  return (['admin', 'planner', 'assistant'] as const).filter(
    (role) => canApprove(actor, { userId: '', teamId: team }, { role, teamId: team }).allowed,
  );
}

/** 일괄 요청을 서버 한도로 나눈다 */
export function chunk<T>(items: readonly T[], size = BULK_MAX): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
