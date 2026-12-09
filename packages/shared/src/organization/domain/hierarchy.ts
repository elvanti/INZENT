// 조직도: 구성원은 팀 소속과 상위자를 따로 가진다(조직 → 팀 → 구성원). 표시에만 쓰고 권한은 역할로 정한다.
import type { OrgRole } from './roles.js';

export interface OrgMember {
  userId: string;
  role: OrgRole;
  teamId: string | null;
  parentUserId: string | null;
}

export interface OrgTeam {
  id: string;
  leaderUserId: string | null;
}

export interface OrgNode {
  userId: string;
  children: OrgNode[];
}

/** userId 의 상위자를 newParent 로 바꾸면 순환이 생기는지(자기 자신 포함). */
export function wouldCreateCycle(
  members: readonly Pick<OrgMember, 'userId' | 'parentUserId'>[],
  userId: string,
  newParent: string | null,
): boolean {
  if (newParent === null) return false;
  const parentOf = new Map(members.map((m) => [m.userId, m.parentUserId]));
  const seen = new Set<string>();
  for (let cur: string | null | undefined = newParent; cur; cur = parentOf.get(cur)) {
    if (cur === userId) return true;
    if (seen.has(cur)) return true; // 이미 깨진 자료: 바꾸지 않는 쪽이 안전하다
    seen.add(cur);
  }
  return false;
}

/** 상위자를 정하지 않았을 때: 팀장(본인이 아니면) → 대표. 대표 자신은 없음. */
export function defaultParent(
  member: Pick<OrgMember, 'userId' | 'role' | 'teamId'>,
  teams: readonly OrgTeam[],
  ownerUserId: string,
): string | null {
  if (member.role === 'owner') return null;
  const leader = member.teamId ? teams.find((t) => t.id === member.teamId)?.leaderUserId : null;
  if (leader && leader !== member.userId) return leader;
  return member.userId === ownerUserId ? null : ownerUserId;
}

/**
 * 조직도 트리. 상위자가 없거나 목록에 없는 구성원은 뿌리(보통 대표 하나)가 된다.
 * 자식은 입력 순서를 지킨다(정렬은 호출자가 정한다).
 */
export function buildOrgChart(members: readonly Pick<OrgMember, 'userId' | 'parentUserId'>[]): OrgNode[] {
  const nodes = new Map<string, OrgNode>(members.map((m) => [m.userId, { userId: m.userId, children: [] }]));
  const roots: OrgNode[] = [];
  for (const m of members) {
    const node = nodes.get(m.userId)!;
    const parent = m.parentUserId ? nodes.get(m.parentUserId) : undefined;
    if (parent && !wouldCreateCycle(members, m.userId, m.parentUserId)) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
