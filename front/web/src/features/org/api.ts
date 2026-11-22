// 조직 관리 API(TASK-016): 구성원·역할·초대·보조자 배정. DB 정책이 최종(owner/admin), 화면은 shared rbac로 먼저 가린다.
import type { TenantRole } from '../../platform/api/auth';
import { api } from '../../platform/api';

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: TenantRole;
  status: string;
}
export interface Assignment {
  assistantUserId: string;
  plannerUserId: string;
  createdAt: string;
  revokedAt: string | null;
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const orgApi = {
  members: () => api.request<{ members: Member[] }>('/tenant/members'),
  changeRole: (userId: string, role: TenantRole) =>
    api.request<{ userId: string; role: TenantRole }>(`/tenant/members/${userId}`, json('PATCH', { role })),
  invite: (email: string, role: Exclude<TenantRole, 'owner'>) =>
    api.request<{ invitationId: string; expiresAt: string; mailSent: boolean }>(
      '/tenant/invitations',
      json('POST', { email, role }),
    ),
  assignments: () => api.request<{ items: Assignment[] }>('/tenant/assistant-assignments'),
  assign: (assistantUserId: string, plannerUserId: string) =>
    api.request<unknown>('/tenant/assistant-assignments', json('POST', { assistantUserId, plannerUserId })),
  unassign: (assistantUserId: string, plannerUserId: string) =>
    api.request<null>('/tenant/assistant-assignments/revoke', json('POST', { assistantUserId, plannerUserId })),
};
