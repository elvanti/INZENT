// 단리 이자 계산(예금·적금). 원 단위 정수, 이자는 원 미만 버림, 세금은 항목마다 10원 미만 버림(은행 관행).
// 세율(2026-12 기준): 일반과세 15.4% = 이자소득세 14% + 지방소득세(소득세의 10%), 세금우대 9.5% = 소득세 9% + 농어촌특별세 0.5%.

export const INTEREST_KINDS = ['deposit', 'installment'] as const;
export type InterestKind = (typeof INTEREST_KINDS)[number];
export const INTEREST_KIND_LABELS: Record<InterestKind, string> = {
  deposit: '예금(한 번에 맡김)',
  installment: '적금(매달 같은 금액)',
};

export const INTEREST_TAXES = ['general', 'preferential', 'exempt'] as const;
export type InterestTax = (typeof INTEREST_TAXES)[number];
export const INTEREST_TAX_LABELS: Record<InterestTax, string> = {
  general: '일반과세 15.4%',
  preferential: '세금우대 9.5%',
  exempt: '비과세',
};

export interface SimpleInterestInput {
  kind: InterestKind;
  /** 예금: 맡기는 돈, 적금: 매달 넣는 돈(원). */
  amount: number;
  /** 연 이율(%). 예: 3.5 */
  annualRate: number;
  /** 기간(개월). */
  months: number;
  tax: InterestTax;
}

export interface SimpleInterestResult {
  /** 넣은 원금 합계. */
  principal: number;
  /** 세전 이자. */
  interest: number;
  tax: number;
  /** 세후 이자. */
  netInterest: number;
  /** 만기에 받는 돈(원금 + 세후 이자). */
  maturity: number;
}

const floor10 = (n: number) => Math.floor(n / 10) * 10;

/** 세금(원). 항목별로 10원 미만 버림. */
export function interestTax(interest: number, tax: InterestTax): number {
  if (tax === 'exempt') return 0;
  if (tax === 'preferential') return floor10(interest * 0.09) + floor10(interest * 0.005);
  const income = floor10(interest * 0.14);
  return income + floor10(income * 0.1);
}

/** 입력이 잘못됐으면 null(금액·기간은 양의 정수, 이율은 0~100%). */
export function calculateSimpleInterest(input: SimpleInterestInput): SimpleInterestResult | null {
  const { amount, annualRate, months } = input;
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  if (!Number.isInteger(months) || months <= 0 || months > 600) return null;
  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > 100) return null;
  // 소수 이율의 부동소수 오차를 줄이려고 만분율(0.01%) 정수로 바꿔 곱한다
  const bp = Math.round(annualRate * 100);
  const principal = input.kind === 'deposit' ? amount : amount * months;
  // 적금 단리: k 번째 달에 넣은 돈은 (months − k + 1) 개월 동안 이자가 붙는다 → 합 = n(n+1)/2 개월분
  const monthUnits = input.kind === 'deposit' ? amount * months : (amount * months * (months + 1)) / 2;
  const interest = Math.floor((monthUnits * bp) / (12 * 10_000));
  const tax = interestTax(interest, input.tax);
  return { principal, interest, tax, netInterest: interest - tax, maturity: principal + interest - tax };
}
