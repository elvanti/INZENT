// 고객 접근 규칙. 열람은 DB RLS `owner_scope`(plan/schema.md §7)와 같은 판단을 화면·API 에서 미리 하기 위한 것이다.
// 최종 강제는 DB RLS 가 한다. 이 함수는 버튼 노출·사전 검사용.
import type { TenantRole } from '../roles.js';
import type { Customer } from './types.js';

export interface CustomerViewer {
  tenantId: string;
  userId: string;
  role: TenantRole;
  /** assistant 일 때, 대리 입력을 맡은 planner 의 userId 목록(취소되지 않은 assistant_assignment). */
  assignedPlannerIds?: readonly string[];
}

type Target = Pick<Customer, 'tenantId' | 'ownerUserId'>;

const isAssignedAssistant = (v: CustomerViewer, c: Target) =>
  v.role === 'assistant' && (v.assignedPlannerIds ?? []).includes(c.ownerUserId);

/** 비민감 정보 열람. 등록자 본인, owner·admin, 담당 planner 에 배정된 assistant. 다른 테넌트는 항상 거부. */
export function canViewCustomer(viewer: CustomerViewer, customer: Target): boolean {
  if (viewer.tenantId !== customer.tenantId) return false;
  return (
    customer.ownerUserId === viewer.userId ||
    viewer.role === 'owner' ||
    viewer.role === 'admin' ||
    isAssignedAssistant(viewer, customer)
  );
}

/**
 * 수정·삭제. [제안] 문서에 규칙이 없다(역할별 권한 매트릭스는 TASK-013).
 * 등록자 본인과 배정된 assistant(대리 입력)만. owner·admin 은 열람만 한다.
 */
export function canEditCustomer(viewer: CustomerViewer, customer: Target): boolean {
  if (viewer.tenantId !== customer.tenantId) return false;
  return customer.ownerUserId === viewer.userId || isAssignedAssistant(viewer, customer);
}

/**
 * 민감정보 복호화(주민번호 13자리·병력). 등록자 본인만(D-024: 등록자 기기 공개키로만 래핑).
 * owner·admin·assistant 는 복호화할 수 없다. 실제 복호화에는 기기 키와 `mfa_at` 게이트(TASK-033)도 필요하다.
 */
export function canDecryptCustomerSensitive(viewer: CustomerViewer, customer: Target): boolean {
  return viewer.tenantId === customer.tenantId && customer.ownerUserId === viewer.userId;
}

/** 볼 수 있는 고객만 남긴다. */
export function filterVisibleCustomers<T extends Target>(viewer: CustomerViewer, customers: readonly T[]): T[] {
  return customers.filter((c) => canViewCustomer(viewer, c));
}
