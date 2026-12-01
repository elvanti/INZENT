// 청구 접근 규칙. [제안] 고객 접근 규칙(owner_scope, plan/schema.md §7)과 같은 열람 판단 + assistant 는 복호화 불가(S02).
// 최종 강제는 DB RLS·문지기(mfa_at) 가 한다. 이 함수들은 버튼 노출·사전 검사용.
// - 열람: 담당 설계사, owner·admin, 배정된 assistant
// - 작성·수정·메모/지급액·재청구: 담당 설계사, 배정된 assistant(대리 입력)
// - 문서 생성·전송(복호화 필요): 담당 설계사만. assistant 는 복호화 불가, owner·admin 은 남의 청구를 보내지 않는다.
// - 삭제: 담당 설계사, owner·admin
import type { TenantRole } from '../roles.js';
import type { ClaimRecord } from './types.js';

export interface ClaimViewer {
  tenantId: string;
  userId: string;
  role: TenantRole;
  assignedPlannerIds?: readonly string[] | undefined;
}

type Target = Pick<ClaimRecord, 'tenantId' | 'ownerUserId'>;

const sameTenant = (v: ClaimViewer, c: Target) => v.tenantId === c.tenantId;
const isOwner = (v: ClaimViewer, c: Target) => c.ownerUserId === v.userId;
const isAssigned = (v: ClaimViewer, c: Target) =>
  v.role === 'assistant' && (v.assignedPlannerIds ?? []).includes(c.ownerUserId);

export function canViewClaim(v: ClaimViewer, c: Target): boolean {
  return sameTenant(v, c) && (isOwner(v, c) || v.role === 'owner' || v.role === 'admin' || isAssigned(v, c));
}

export function canEditClaim(v: ClaimViewer, c: Target): boolean {
  return sameTenant(v, c) && (isOwner(v, c) || isAssigned(v, c));
}

export function canSendClaim(v: ClaimViewer, c: Target): boolean {
  return sameTenant(v, c) && isOwner(v, c) && v.role !== 'assistant';
}

export function canDeleteClaim(v: ClaimViewer, c: Target): boolean {
  return sameTenant(v, c) && (isOwner(v, c) || v.role === 'owner' || v.role === 'admin');
}

export function filterVisibleClaims<T extends Target>(v: ClaimViewer, list: readonly T[]): T[] {
  return list.filter((c) => canViewClaim(v, c));
}
