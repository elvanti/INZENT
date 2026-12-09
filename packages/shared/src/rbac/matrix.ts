// 역할 → 권한 매트릭스(ref.role_permission 시드). 역할을 추가하면 여기 행을 함께 추가한다(extensibility E3).
import type { PlatformRole, TenantRole } from '../roles.js';
import { RBAC_PERMISSIONS, RBAC_PERMISSION_NAMES, type RbacPermission } from './catalog.js';

const TENANT_ALL = RBAC_PERMISSION_NAMES.filter((x) => RBAC_PERMISSIONS[x].scope === 'tenant');
/** 되돌릴 수 없거나 돈이 걸린 조치는 소유자만. */
const OWNER_ONLY: readonly RbacPermission[] = [
  'tenant.close',
  'tenant.transfer_ownership',
  'tenant.billing',
  'join_code.rotate',
  'team.lead.appoint',
];
/** D-030 1: admin = 비민감 관리만. 민감 표시가 없어도 admin에서 빼는 권한(키 분실 선언 = 덮어쓰기, 되돌릴 수 없음). DB 시드 0004와 같다. */
const NOT_ADMIN: readonly RbacPermission[] = ['key.loss_declare'];

const PLANNER: readonly RbacPermission[] = [
  'customer.read',
  'customer.write',
  'customer.delete',
  'customer.import',
  'customer.sensitive.read',
  'consent.record',
  'policy.read',
  'policy.write',
  'claim.read',
  'claim.write',
  'claim.delete',
  'claim.send',
  'claim.export',
  'claim.export_unmasked',
  'signing_link.send',
  'signing_link.revoke',
  'device.approve',
  'key.loss_declare',
  'audit.read_self',
  'join_code.read',
];

/** 팀장 = 플래너 + 자기 팀 관리(0053). 범위(자기 팀)는 DB 함수·정책이 본다. */
const TEAM_LEAD: readonly RbacPermission[] = [...PLANNER, 'team.update', 'member.approve', 'member.place'];

/** 작성 보조: 복호화·전송·삭제·평문 반출·링크 발송 없음(S02 "복호화 불가"). */
const ASSISTANT: readonly RbacPermission[] = [
  'customer.read',
  'customer.write',
  'customer.import',
  'consent.record',
  'policy.read',
  'policy.write',
  'claim.read',
  'claim.write',
  'claim.export',
  'audit.read_self',
];

const freeze = (xs: readonly RbacPermission[]): readonly RbacPermission[] => Object.freeze([...xs]);

/**
 * admin: 관리용. 소유자 전용 조치와 민감 권한(복호화·평문 반출·전송·기기 승인)을 뺀다
 * (schema owner_scope: "관리자는 비민감 열람 가능, 복호화 불가"). 고객을 직접 맡는 사람은 planner 역할을 쓴다.
 */
export const RBAC_ROLE_MATRIX: Readonly<Record<TenantRole | PlatformRole, readonly RbacPermission[]>> = Object.freeze({
  owner: freeze(TENANT_ALL),
  admin: freeze(
    TENANT_ALL.filter((x) => !OWNER_ONLY.includes(x) && !NOT_ADMIN.includes(x) && !RBAC_PERMISSIONS[x].sensitive),
  ),
  team_lead: freeze(TEAM_LEAD),
  planner: freeze(PLANNER),
  assistant: freeze(ASSISTANT),
  operator: freeze([
    'platform.tenant.read',
    'platform.plan.manage',
    'platform.usage.read',
    'platform.insurer.manage',
    'platform.template.manage',
  ]),
  /** support.tenant.read는 역할 표에 없다. 유효한 대리 접속 승인이 있을 때 supportCan으로만 허용. */
  support: freeze(['platform.tenant.read']),
});

/** ref.role_permission 시드 행(역할, 권한 순 정렬). */
export function rolePermissionSeedRows(): { role: TenantRole | PlatformRole; permission: RbacPermission }[] {
  return (Object.entries(RBAC_ROLE_MATRIX) as [TenantRole | PlatformRole, readonly RbacPermission[]][])
    .flatMap(([role, perms]) => perms.map((permission) => ({ role, permission })))
    .sort((a, b) => `${a.role}:${a.permission}`.localeCompare(`${b.role}:${b.permission}`, 'en'));
}
