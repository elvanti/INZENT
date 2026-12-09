import type { TenantRole } from '../../roles.js';

// 팀장은 DB 열거형(0052)과 함께 TENANT_ROLES 에 들어간다. 그 전까지 여기서 더해 두고, 들어간 뒤에도 합집합이라 그대로 맞다.
export type OrgRole = TenantRole | 'team_lead';
