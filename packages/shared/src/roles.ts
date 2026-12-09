// 역할·권한 상수. 근거: plan/schema.md §3-0 `app.tenant_role`, plan/scope-draft.md S02(플랫폼 역할 [제안]),
// plan/extensibility.md §1·§2-1 E3(권한 이름 기반 인가, 권한 이름은 추가만·의미 변경 금지).
// 역할별 권한 매트릭스(role_permission 시드)는 문서에 없어 여기에 두지 않는다(TASK-013에서 정의).
export const TENANT_ROLES = ['owner', 'admin', 'team_lead', 'planner', 'assistant'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export const PLATFORM_ROLES = ['operator', 'support'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

// 문서에 이름이 명시된 권한만 둔다(extensibility §1 표의 `app.role_can('claim.send')`).
export const PERMISSIONS = {
  claimSend: 'claim.send',
} as const;
export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
