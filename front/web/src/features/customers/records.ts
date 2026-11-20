// 고객 부가 기록(TASK-043·047 서버): 보험 계약, 가족 관계. 비민감 값만.
import { api } from '../../platform/api';

export interface Policy {
  id: string;
  customerId: string;
  insurerId: number | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  premiumKrw: number | null;
  contractDate: string | null;
  version: number;
  status: string;
  maturityDate: string | null;
  maturingSoon: boolean;
}
export const RELATION_CODES = ['배우자', '부', '모', '부모', '자녀', '형제자매', '기타'] as const;
export interface Relation {
  relatedCustomerId: string;
  relatedName: string;
  relationCode: string;
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const recordsApi = {
  policies: (customerId: string) => api.request<{ items: Policy[] }>(`/customers/${customerId}/policies`),
  addPolicy: (
    customerId: string,
    b: {
      productName: string;
      line: string | null;
      insurerId: number | null;
      policyNumber: string | null;
      premium: number | null;
      contractDate: string | null;
    },
  ) =>
    // 계약자·피보험자는 기본으로 이 고객(서버 규칙: 고객을 고르거나 이름을 넣어야 함)
    api.request<Policy>(
      `/customers/${customerId}/policies`,
      json('POST', { contractorCustomerId: customerId, insuredCustomerId: customerId, ...b }),
    ),
  removePolicy: (id: string) => api.request<null>(`/policies/${id}`, { method: 'DELETE' }),
  relations: (customerId: string) => api.request<{ items: Relation[] }>(`/customers/${customerId}/relations`),
  addRelation: (customerId: string, relatedCustomerId: string, relationCode: string) =>
    api.request<Relation>(`/customers/${customerId}/relations`, json('POST', { relatedCustomerId, relationCode })),
  removeRelation: (customerId: string, relatedId: string) =>
    api.request<null>(`/customers/${customerId}/relations/${relatedId}`, { method: 'DELETE' }),
};
