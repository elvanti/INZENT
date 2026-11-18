// 고객 API(TASK-041/046 서버) 호출. 민감 값은 이 파일을 거치지 않는다 — sensitive.ts가 암호화한 봉투만 보낸다.
import { api } from '../../platform/api';

export interface CustomerListItem {
  id: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: 'M' | 'F' | null;
  rrnMasked: string;
  ownerUserId: string;
  updatedAt: string;
}
export interface CustomerDetail extends Omit<CustomerListItem, 'updatedAt'> {
  createdByUserId: string;
  customerType: string;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  memo: string | null;
  createdVia: string;
  version: number;
  updatedAt: string;
}
/** 서버 검증과 같은 입력 모양(@bozone/shared CustomerInput). 주민번호는 앞 6자리 + 뒷자리 첫 숫자만(평문 열) */
export interface CustomerFields {
  name: string;
  phone?: string | null;
  birthDate?: string | null;
  gender?: 'M' | 'F' | null;
  rrnFront6?: string | null;
  rrnBack1?: string | null;
  jobText?: string | null;
  workplaceName?: string | null;
  homeAddress?: string | null;
  homeAddressDetail?: string | null;
  isDriver?: boolean | null;
  memo?: string | null;
}

const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const customersApi = {
  list: (p: { q?: string; sort?: 'name' | 'recent'; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (p.q) qs.set('q', p.q);
    qs.set('sort', p.sort ?? 'name');
    qs.set('limit', String(p.limit ?? 20));
    qs.set('offset', String(p.offset ?? 0));
    return api.request<{ items: CustomerListItem[]; total: number }>(`/customers?${qs}`);
  },
  get: (id: string) => api.request<CustomerDetail>(`/customers/${id}`),
  create: (fields: CustomerFields, allowDuplicate = false) =>
    api.request<CustomerDetail>('/customers', { method: 'POST', ...json({ fields, allowDuplicate }) }),
  update: (id: string, version: number, fields: CustomerFields) =>
    api.request<CustomerDetail>(`/customers/${id}`, { method: 'PATCH', ...json({ version, fields }) }),
  remove: (id: string) => api.request<null>(`/customers/${id}`, { method: 'DELETE' }),
  features: () => api.request<{ features: Record<string, boolean> }>('/me/features'),
};
