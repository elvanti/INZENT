// 월별 계약 실적: 예정·완료 건수와 월납보험료 합계.
import { addMonths, toYearMonth } from './months.js';
import { isCompleted, type PerformanceContract, type RecognitionBasis, type YearMonth } from './types.js';

export interface MonthlyFigures {
  plannedCount: number;
  plannedPremium: number;
  completedCount: number;
  completedPremium: number;
  /** 완료 중 지금 실효·해지 상태인 것. */
  lostCount: number;
  lostPremium: number;
}

export const emptyFigures = (): MonthlyFigures => ({
  plannedCount: 0,
  plannedPremium: 0,
  completedCount: 0,
  completedPremium: 0,
  lostCount: 0,
  lostPremium: 0,
});

/** 완료 실적이 잡히는 달. 기준에 맞는 날짜가 없으면 null. */
export function recognitionMonth(c: PerformanceContract, basis: RecognitionBasis): YearMonth | null {
  if (!isCompleted(c.status)) return null;
  const date = basis === 'firstPayment' ? (c.firstPaidDate ?? c.contractDate) : c.contractDate;
  return toYearMonth(date);
}

/** 예정 실적이 잡히는 달(예정일). planned 만. */
export function plannedMonth(c: PerformanceContract): YearMonth | null {
  return c.status === 'planned' ? toYearMonth(c.expectedDate) : null;
}

/** 계약 목록을 그달 숫자로 모은다. */
export function sumMonth(
  contracts: readonly PerformanceContract[],
  month: YearMonth,
  basis: RecognitionBasis = 'contract',
): MonthlyFigures {
  const f = emptyFigures();
  for (const c of contracts) {
    if (plannedMonth(c) === month) {
      f.plannedCount += 1;
      f.plannedPremium += c.monthlyPremium;
    }
    if (recognitionMonth(c, basis) === month) {
      f.completedCount += 1;
      f.completedPremium += c.monthlyPremium;
      if (c.status === 'lapsed' || c.status === 'terminated') {
        f.lostCount += 1;
        f.lostPremium += c.monthlyPremium;
      }
    }
  }
  return f;
}

/** 묶음 키(설계사·팀 등)별로 그달 숫자를 모은다. */
export function sumMonthBy(
  contracts: readonly PerformanceContract[],
  month: YearMonth,
  keyOf: (c: PerformanceContract) => string | null,
  basis: RecognitionBasis = 'contract',
): Map<string, MonthlyFigures> {
  const groups = new Map<string, PerformanceContract[]>();
  for (const c of contracts) {
    const k = keyOf(c);
    if (k === null) continue;
    const g = groups.get(k);
    if (g) g.push(c);
    else groups.set(k, [c]);
  }
  const out = new Map<string, MonthlyFigures>();
  for (const [k, g] of groups) out.set(k, sumMonth(g, month, basis));
  return out;
}

/** 끝 달부터 거슬러 n 개월 추이(오래된 달이 앞). 차트용. */
export function monthlyTrend(
  contracts: readonly PerformanceContract[],
  endMonth: YearMonth,
  months: number,
  basis: RecognitionBasis = 'contract',
): { month: YearMonth; figures: MonthlyFigures }[] {
  const out: { month: YearMonth; figures: MonthlyFigures }[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const month = addMonths(endMonth, -i);
    out.push({ month, figures: sumMonth(contracts, month, basis) });
  }
  return out;
}
