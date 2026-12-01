// 일정 열람 규칙. [제안] 고객 접근 규칙(owner_scope, plan/schema.md §7)과 같은 판단을 쓴다.
// 최종 강제는 DB RLS 가 한다. 이 함수들은 화면에 넘기기 전 거르기용.
// - 열람: 담당 설계사 본인, owner·admin, 담당 설계사에 배정된 assistant. 다른 테넌트는 거부.
import type { TenantRole } from '../roles.js';
import type { ScheduleSources } from './types.js';

export interface ScheduleViewer {
  tenantId: string;
  userId: string;
  role: TenantRole;
  /** assistant 일 때 대리 입력을 맡은 planner 의 userId. */
  assignedPlannerIds?: readonly string[] | undefined;
}

export function canViewScheduleOf(viewer: ScheduleViewer, target: { tenantId: string; ownerUserId: string }): boolean {
  if (viewer.tenantId !== target.tenantId) return false;
  return (
    target.ownerUserId === viewer.userId ||
    viewer.role === 'owner' ||
    viewer.role === 'admin' ||
    (viewer.role === 'assistant' && (viewer.assignedPlannerIds ?? []).includes(target.ownerUserId))
  );
}

/** 볼 수 있는 고객·그 고객의 증권·볼 수 있는 상담만 남긴다. */
export function filterVisibleScheduleSources(viewer: ScheduleViewer, sources: ScheduleSources): ScheduleSources {
  const customers = sources.customers.filter((c) => canViewScheduleOf(viewer, c));
  const ids = new Set(customers.map((c) => c.id));
  return {
    customers,
    policies: (sources.policies ?? []).filter((p) => ids.has(p.customerId)),
    consultations: (sources.consultations ?? []).filter((s) =>
      canViewScheduleOf(viewer, { tenantId: s.tenantId, ownerUserId: s.plannerUserId }),
    ),
  };
}
