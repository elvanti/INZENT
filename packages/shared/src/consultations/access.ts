// 상담 기록 접근 규칙. [제안] 고객 접근 규칙(owner_scope, plan/schema.md §7)과 같은 판단을 쓴다.
// 최종 강제는 DB RLS 가 한다. 이 함수들은 버튼 노출·사전 검사용.
// - 열람: 담당 설계사 본인, owner·admin, 담당 설계사에 배정된 assistant
// - 등록·수정·완료 표시·취소: 담당 설계사 본인, 배정된 assistant(대리 입력). owner·admin 은 열람만.
import type { TenantRole } from '../roles.js';
import type { Consultation } from './types.js';

export interface ConsultationViewer {
  tenantId: string;
  userId: string;
  role: TenantRole;
  /** assistant 일 때 대리 입력을 맡은 planner 의 userId. */
  assignedPlannerIds?: readonly string[];
}

type Target = Pick<Consultation, 'tenantId' | 'plannerUserId'>;

const isAssignedAssistant = (v: ConsultationViewer, plannerUserId: string) =>
  v.role === 'assistant' && (v.assignedPlannerIds ?? []).includes(plannerUserId);

export function canViewConsultation(viewer: ConsultationViewer, c: Target): boolean {
  if (viewer.tenantId !== c.tenantId) return false;
  return (
    c.plannerUserId === viewer.userId ||
    viewer.role === 'owner' ||
    viewer.role === 'admin' ||
    isAssignedAssistant(viewer, c.plannerUserId)
  );
}

export function canEditConsultation(viewer: ConsultationViewer, c: Target): boolean {
  if (viewer.tenantId !== c.tenantId) return false;
  return c.plannerUserId === viewer.userId || isAssignedAssistant(viewer, c.plannerUserId);
}

/** 이 사람이 상담을 등록해 줄 수 있는 설계사 목록. 본인이 planner·owner·admin 이면 본인, assistant 면 배정 설계사. */
export function registrablePlannerIds(viewer: ConsultationViewer): string[] {
  if (viewer.role === 'assistant') return [...(viewer.assignedPlannerIds ?? [])];
  return [viewer.userId];
}

export function filterVisibleConsultations<T extends Target>(viewer: ConsultationViewer, list: readonly T[]): T[] {
  return list.filter((c) => canViewConsultation(viewer, c));
}
