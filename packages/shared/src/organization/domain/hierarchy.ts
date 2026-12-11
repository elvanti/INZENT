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

export type ParentIndex = ReadonlyMap<string, string | null>;

/** userId → 상위자. 여러 구성원을 한 번에 검사할 때는 한 번 만들어 wouldCreateCycle 에 넘긴다(구성원마다 만들면 O(N²)). */
export function parentIndex(members: readonly Pick<OrgMember, 'userId' | 'parentUserId'>[]): ParentIndex {
  return new Map(members.map((m) => [m.userId, m.parentUserId]));
}

/** userId 의 상위자를 newParent 로 바꾸면 순환이 생기는지(자기 자신 포함). */
export function wouldCreateCycle(
  members: readonly Pick<OrgMember, 'userId' | 'parentUserId'>[] | ParentIndex,
  userId: string,
  newParent: string | null,
): boolean {
  if (newParent === null) return false;
  const parentOf = members instanceof Map ? members : parentIndex(members as readonly OrgMember[]);
  const seen = new Set<string>();
  for (let cur: string | null | undefined = newParent; cur; cur = parentOf.get(cur)) {
    if (cur === userId) return true;
    if (seen.has(cur)) return true; // 이미 깨진 자료: 바꾸지 않는 쪽이 안전하다
    seen.add(cur);
  }
  return false;
}

/**
 * 상위자를 정하지 않았을 때: 그 팀의 팀장(본인이 아니면). 팀이 없으면 활성 대표가 1명일 때 그 대표,
 * 여럿이면 누구 아래인지 정할 수 없어 없음(조직 바로 아래). DB app.approve_join 과 같다.
 */
export function defaultParent(
  member: Pick<OrgMember, 'userId' | 'teamId'>,
  teams: readonly OrgTeam[],
  ownerIds: readonly string[] = [],
): string | null {
  const pick = member.teamId
    ? teams.find((t) => t.id === member.teamId)?.leaderUserId
    : ownerIds.length === 1
      ? ownerIds[0]
      : null;
  return pick && pick !== member.userId ? pick : null;
}

/**
 * 조직도 트리. 상위자가 없거나 목록에 없는 구성원은 뿌리(대표들·조직 바로 아래)가 된다.
 * 자식은 입력 순서를 지킨다(정렬은 호출자가 정한다).
 */
export function buildOrgChart(members: readonly Pick<OrgMember, 'userId' | 'parentUserId'>[]): OrgNode[] {
  const nodes = new Map<string, OrgNode>(members.map((m) => [m.userId, { userId: m.userId, children: [] }]));
  const roots: OrgNode[] = [];
  const parents = parentIndex(members);
  for (const m of members) {
    const node = nodes.get(m.userId)!;
    const parent = m.parentUserId ? nodes.get(m.parentUserId) : undefined;
    if (parent && !wouldCreateCycle(parents, m.userId, m.parentUserId)) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
