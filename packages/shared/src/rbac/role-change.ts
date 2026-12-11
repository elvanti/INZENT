// 구성원 역할 변경 규칙(D-030 2, #19 B1). DB 트리거 app.membership_guard(0002)와 같은 규칙이며, API·화면이 먼저 쓴다.
import { TENANT_ROLES, type TenantRole } from '../roles.js';
import { roleCan } from './authorize.js';

export type RoleChangeDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        | 'not_permitted'
        | 'unknown_role'
        | 'self_change'
        | 'owner_transfer_only'
        | 'team_lead_appoint_only'
        | 'admin_scope';
    };

const isTenantRole = (r: string): r is TenantRole => (TENANT_ROLES as readonly string[]).includes(r);
const ADMIN_MANAGED: readonly string[] = ['planner', 'assistant'];

/**
 * actor가 target의 역할을 nextRole로 바꿀 수 있는지.
 * owner는 소유권 이전(tenant.transfer_ownership)으로만 주고 뺀다 → 마지막 owner 강등도 이 경로로는 불가.
 * 자기 역할 변경 금지, admin은 planner/assistant인 구성원을 planner/assistant로만.
 */
export function canChangeMemberRole(input: {
  actorRole: string;
  actorUserId: string;
  targetUserId: string;
  targetCurrentRole: string;
  nextRole: string;
}): RoleChangeDecision {
  const { actorRole, actorUserId, targetUserId, targetCurrentRole, nextRole } = input;
  if (!isTenantRole(actorRole) || !roleCan(actorRole, 'member.manage'))
    return { allowed: false, reason: 'not_permitted' };
  if (!isTenantRole(targetCurrentRole) || !isTenantRole(nextRole)) return { allowed: false, reason: 'unknown_role' };
  if (actorUserId === targetUserId) return { allowed: false, reason: 'self_change' };
  if (targetCurrentRole === 'owner' || nextRole === 'owner') return { allowed: false, reason: 'owner_transfer_only' };
  // 팀장은 팀 임명(app.appoint_team_lead)으로만 주고 뺀다(0057 membership_guard 와 같다)
  if (targetCurrentRole === 'team_lead' || nextRole === 'team_lead')
    return { allowed: false, reason: 'team_lead_appoint_only' };
  if (actorRole === 'admin' && !(ADMIN_MANAGED.includes(targetCurrentRole) && ADMIN_MANAGED.includes(nextRole)))
    return { allowed: false, reason: 'admin_scope' };
  return { allowed: true };
}

export const ROLE_CHANGE_DENIED_MESSAGES: Record<Exclude<RoleChangeDecision, { allowed: true }>['reason'], string> = {
  not_permitted: '역할을 바꿀 권한이 없습니다.',
  unknown_role: '알 수 없는 역할입니다.',
  self_change: '자기 역할은 바꿀 수 없습니다.',
  owner_transfer_only: '대표자 역할은 대표자 임명·해임으로만 바꿀 수 있습니다.',
  team_lead_appoint_only: '팀장 역할은 팀장 임명으로만 바꿀 수 있습니다.',
  admin_scope: '관리자는 설계사·보조자 사이만 바꿀 수 있습니다.',
};
