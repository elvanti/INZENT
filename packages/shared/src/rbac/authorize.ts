import { RBAC_PERMISSIONS, isRbacPermission } from './catalog.js';
import { RBAC_ROLE_MATRIX } from './matrix.js';

/** 역할이 권한 이름을 가지는지. 모르는 역할·권한은 false. */
export function roleCan(role: string, permission: string): boolean {
  if (!Object.hasOwn(RBAC_ROLE_MATRIX, role) || !isRbacPermission(permission)) return false;
  return (RBAC_ROLE_MATRIX[role as keyof typeof RBAC_ROLE_MATRIX] as readonly string[]).includes(permission);
}

export type RbacDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'unknown_role' | 'unknown_permission' | 'not_permitted' | 'mfa_required' | 'grant_required';
    };

/**
 * 인가 판정. mfaFresh는 문지기(TASK-033)가 계산한 "최근 MFA 여부"(now − mfa_at ≤ 5분 등).
 * 담당 범위(누구의 고객인지)는 이 함수가 보지 않는다.
 */
export function authorizeRole(input: { role: string; permission: string; mfaFresh: boolean }): RbacDecision {
  const { role, permission, mfaFresh } = input;
  if (!Object.hasOwn(RBAC_ROLE_MATRIX, role)) return { allowed: false, reason: 'unknown_role' };
  if (!isRbacPermission(permission)) return { allowed: false, reason: 'unknown_permission' };
  // 대리 접속 권한은 승인(테넌트·기간)을 봐야 하므로 이 함수로는 허용하지 않는다 → supportCan.
  if (RBAC_PERMISSIONS[permission].scope === 'support') return { allowed: false, reason: 'grant_required' };
  if (!roleCan(role, permission)) return { allowed: false, reason: 'not_permitted' };
  if (RBAC_PERMISSIONS[permission].mfa && mfaFresh !== true) return { allowed: false, reason: 'mfa_required' };
  return { allowed: true };
}
