// 회차 유지율. [제안] 업계 관행대로 13회차·25회차, 보험료 기준을 기본으로 한다.
//
// n회차 유지율 = (n회차까지 보험료를 낸 계약의 월납보험료 합) ÷ (n회차 납입 시기가 지난 신계약의 월납보험료 합)
// - 대상: 완료(성립)된 계약 중 n회차 납입 달(계약월 + n − 1)이 기준월 이전 windowMonths 개월 안에 든 것.
// - 유지: paidInstallments ≥ n. 실효·해지됐어도 n회차까지 냈으면 그 회차에서는 유지로 본다.
// - 납입 유예(graceMonths): n회차 납입 달 + 유예 개월이 기준월보다 앞이어야 대상에 넣는다(아직 낼 수 있는 계약 제외).
import { addMonths, monthsBetween, toYearMonth } from './months.js';
import { isCompleted, type PerformanceContract, type YearMonth } from './types.js';

export type RetentionBasis = 'premium' | 'count';

export interface RetentionOptions {
  /** 회차. 기본 13. */
  installment?: number;
  /** 기준월. 이 달까지의 납입을 본다. */
  asOf: YearMonth;
  /** 대상 기간(개월). 기본 12. */
  windowMonths?: number;
  /** 납입 유예 개월. 기본 1. [제안] */
  graceMonths?: number;
  /** 기본 premium. */
  basis?: RetentionBasis;
}

export interface RetentionResult {
  installment: number;
  basis: RetentionBasis;
  eligibleCount: number;
  retainedCount: number;
  eligiblePremium: number;
  retainedPremium: number;
  /** 0~100, 소수 첫째 자리 반올림. 대상이 없으면 null. */
  rate: number | null;
}

export function retentionRate(contracts: readonly PerformanceContract[], options: RetentionOptions): RetentionResult {
  const n = options.installment ?? 13;
  const window = options.windowMonths ?? 12;
  const grace = options.graceMonths ?? 1;
  const basis = options.basis ?? 'premium';
  // n회차 납입 달이 [lastDue − window + 1, lastDue] 안이면 대상.
  const lastDue = addMonths(options.asOf, -grace);
  const firstDue = addMonths(lastDue, -(window - 1));

  let eligibleCount = 0;
  let retainedCount = 0;
  let eligiblePremium = 0;
  let retainedPremium = 0;
  for (const c of contracts) {
    if (!isCompleted(c.status)) continue;
    const start = toYearMonth(c.contractDate);
    if (!start) continue;
    const due = addMonths(start, n - 1);
    if (monthsBetween(firstDue, due) < 0 || monthsBetween(due, lastDue) < 0) continue;
    eligibleCount += 1;
    eligiblePremium += c.monthlyPremium;
    // 납입 회차는 지금까지의 합계라 지난 기준월에는 그 뒤에 낸 회차까지 들어 있다. 첫 납입 달부터 기준월까지
    // 낼 수 있었던 회차 수를 넘지 않게 자른다(그 뒤 납입이 지난 달 유지율을 바꾸지 않게)
    const firstPaid = toYearMonth(c.firstPaidDate) ?? start;
    const paidByAsOf = Math.min(c.paidInstallments, Math.max(0, monthsBetween(firstPaid, options.asOf) + 1));
    if (paidByAsOf >= n) {
      retainedCount += 1;
      retainedPremium += c.monthlyPremium;
    }
  }
  const [num, den] = basis === 'premium' ? [retainedPremium, eligiblePremium] : [retainedCount, eligibleCount];
  return {
    installment: n,
    basis,
    eligibleCount,
    retainedCount,
    eligiblePremium,
    retainedPremium,
    rate: den === 0 ? null : Math.round((num / den) * 1000) / 10,
  };
}
