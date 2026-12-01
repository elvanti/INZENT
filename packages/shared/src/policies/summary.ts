// 고객별 보험내역 요약(F05). premium_krw는 월 보험료로 본다 [제안].
import { kstDate, requireKstTime } from '../time/kst.js';
import { policyMaturityDate, policyPaymentEndDate } from './dates.js';

export interface PolicyRow {
  id: string;
  customerId: string;
  productName: string;
  premiumKrw: number | null;
  contractDate: string | null;
  endTermCode: string | null;
  paymentTermCode: string | null;
  /** 피보험자 생년월일(N세 만기 계산용) */
  insuredBirthDate: string | null;
  deletedAt: string | null;
}

export type CustomerPolicyStatus = 'paying' | 'paid_up' | 'matured' | 'unknown';

export const CUSTOMER_POLICY_STATUS_LABELS: Record<CustomerPolicyStatus, string> = {
  paying: '납입 중',
  paid_up: '납입 완료',
  matured: '만기',
  unknown: '알 수 없음',
};

export interface PolicySummaryItem {
  id: string;
  productName: string;
  status: CustomerPolicyStatus;
  maturityDate: string | null;
  paymentEndDate: string | null;
  /** 30일 안에 만기 */
  maturingSoon: boolean;
  premiumKrw: number | null;
}

/** 만기·납입 종료 당일은 끝난 것으로 본다. 계산할 수 없으면 unknown(합계 제외). */
export function summarizeCustomerPolicies(
  rows: PolicyRow[],
  now: string,
): { items: PolicySummaryItem[]; monthlyPremiumKrw: number; unknownCount: number } {
  const today = kstDate(requireKstTime(now));
  const in30 = kstDate(requireKstTime(today) + 30 * 86_400_000);
  const items = rows
    .filter((r) => !r.deletedAt)
    .map((r): PolicySummaryItem => {
      const maturityDate = policyMaturityDate(r, r.insuredBirthDate);
      const paymentEndDate = policyPaymentEndDate(r, r.insuredBirthDate);
      let status: CustomerPolicyStatus;
      if (maturityDate && maturityDate <= today) status = 'matured';
      else if (paymentEndDate) status = paymentEndDate <= today ? 'paid_up' : 'paying';
      else status = 'unknown';
      return {
        id: r.id,
        productName: r.productName,
        status,
        maturityDate,
        paymentEndDate,
        maturingSoon: status !== 'matured' && !!maturityDate && maturityDate > today && maturityDate <= in30,
        premiumKrw: r.premiumKrw,
      };
    });
  const monthlyPremiumKrw = items
    .filter((i) => i.status === 'paying' && Number.isSafeInteger(i.premiumKrw) && (i.premiumKrw as number) >= 0)
    .reduce((n, i) => n + (i.premiumKrw as number), 0);
  return { items, monthlyPremiumKrw, unknownCount: items.filter((i) => i.status === 'unknown').length };
}
