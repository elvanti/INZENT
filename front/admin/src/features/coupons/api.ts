import { getJson, postJson } from '../../platform/api';

/** 이메일의 사람이 속한 테넌트 하나(그 사람 몫·그 테넌트 공용분) */
export interface CouponAccount {
  tenantId: string;
  tenantName: string;
  tenantKind: string;
  userId: string;
  userName: string;
  role: string;
  userBalance: number;
  poolBalance: number;
}

export const findAccounts = async (email: string) =>
  (await getJson<{ items: CouponAccount[] }>(`/v1/coupons/accounts?${new URLSearchParams({ email })}`)).items;
/** userId null = 공용분(대표·관리자가 구성원에게 나눠 준다) */
export const grantCoupons = (body: { tenantId: string; userId: string | null; quantity: number; memo?: string }) =>
  postJson<{ balance: number }>('/v1/coupons/grant', body);
