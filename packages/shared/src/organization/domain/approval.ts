// 참여 승인·배치 판정(설계 §2). 권한 이름 검사(rbac)는 호출자가 먼저 하고, 여기서는 "자기 팀" 같은 범위만 본다.
// DB 트리거가 같은 규칙을 최종으로 강제한다.
import type { OrgRole } from './roles.js';

export interface Actor {
  userId: string;
  role: OrgRole;
  /** 이 사람이 이끄는 팀(팀장일 때). */
  ledTeamId: string | null;
}

export interface JoinRequest {
  userId: string;
  /** 신청자가 고른 팀(없을 수 있음). */
  teamId: string | null;
}

export interface Placement {
  role: OrgRole;
  teamId: string | null;
}

export type ApprovalDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'not_permitted' | 'other_team' | 'role_not_grantable' | 'self' | 'lead_moves_by_appointment';
    };

/** 승인 때 줄 수 있는 역할. 대표는 이전으로만, 팀장은 임명(team.lead.appoint)으로만 준다. */
const GRANTABLE: Readonly<Partial<Record<OrgRole, readonly OrgRole[]>>> = {
  owner: ['admin', 'planner', 'assistant'],
  admin: ['planner', 'assistant'],
  team_lead: ['planner', 'assistant'],
};

/** actor 가 신청 req 를 placement 로 승인할 수 있는지. */
export function canApprove(actor: Actor, req: JoinRequest, placement: Placement): ApprovalDecision {
  if (actor.userId === req.userId) return { allowed: false, reason: 'self' };
  const grantable = GRANTABLE[actor.role];
  if (!grantable) return { allowed: false, reason: 'not_permitted' };
  if (!grantable.includes(placement.role)) return { allowed: false, reason: 'role_not_grantable' };
  if (actor.role === 'team_lead') {
    // 팀장은 자기 팀으로 신청한 사람만, 자기 팀으로만 들인다
    if (!actor.ledTeamId || req.teamId !== actor.ledTeamId || placement.teamId !== actor.ledTeamId)
      return { allowed: false, reason: 'other_team' };
  }
  return { allowed: true };
}

/** actor 가 구성원 target(지금 팀 target.teamId)을 nextTeamId 로 옮기거나 상위자를 바꿀 수 있는지. */
export function canPlace(
  actor: Actor,
  target: { userId: string; role: OrgRole; teamId: string | null },
  nextTeamId: string | null,
): ApprovalDecision {
  // 팀장의 팀은 팀장 임명으로만 바뀐다(DB app.place_member 와 같다). 같은 팀 안에서 상위자만 바꾸는 것은 된다
  if (target.role === 'team_lead' && nextTeamId !== target.teamId)
    return { allowed: false, reason: 'lead_moves_by_appointment' };
  if (actor.role === 'owner' || actor.role === 'admin') {
    // 관리자는 대표를 옮기지 못한다
    if (actor.role === 'admin' && target.role === 'owner') return { allowed: false, reason: 'not_permitted' };
    return { allowed: true };
  }
  if (actor.role === 'team_lead') {
    if (target.userId === actor.userId) return { allowed: false, reason: 'self' };
    if (!actor.ledTeamId || target.teamId !== actor.ledTeamId || nextTeamId !== actor.ledTeamId)
      return { allowed: false, reason: 'other_team' };
    return { allowed: true };
  }
  return { allowed: false, reason: 'not_permitted' };
}

export const APPROVAL_DENIED_MESSAGES: Record<Exclude<ApprovalDecision, { allowed: true }>['reason'], string> = {
  not_permitted: '이 일을 할 권한이 없습니다.',
  other_team: '자기 팀 구성원만 승인하거나 옮길 수 있습니다.',
  role_not_grantable: '그 역할은 줄 수 없습니다.',
  self: '자기 자신은 승인하거나 옮길 수 없습니다.',
  lead_moves_by_appointment: '팀장의 팀은 팀 탭의 팀장 임명으로 바꿉니다.',
};
