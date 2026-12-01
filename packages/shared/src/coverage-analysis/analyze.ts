// 보장분석: 고객의 보험 목록을 표준 보장 항목별로 모아 권장 금액과 비교한다.
import {
  DiagnosisStatus,
  PolicyStatus,
  UNCLASSIFIED_CODE,
  type CoverageAnalysisRow,
  type CoverageMasterItem,
  type InsurancePolicy,
} from './types.js';

/**
 * 한 표준 보장 항목의 금액을 모은다. 합산에서 뺀 특약(isIncludedInCalc=false)과 미분류는 넣지 않는다.
 * MAX_PER_POLICY 면 증권마다 가장 큰 특약 하나만, SUM 이면 전부 더한다.
 */
export function aggregateCoverage(
  policies: readonly InsurancePolicy[],
  item: Pick<CoverageMasterItem, 'standardCode' | 'calcMethod'>,
): { totalAmount: number; matchedRiderCount: number } {
  let totalAmount = 0;
  let matchedRiderCount = 0;
  for (const p of policies) {
    const amounts = p.riders
      .filter((r) => r.isIncludedInCalc && r.standardCode !== UNCLASSIFIED_CODE && r.standardCode === item.standardCode)
      .map((r) => r.coverageAmount);
    if (amounts.length === 0) continue;
    matchedRiderCount += amounts.length;
    totalAmount += item.calcMethod === 'MAX_PER_POLICY' ? Math.max(...amounts) : amounts.reduce((a, b) => a + b, 0);
  }
  return { totalAmount, matchedRiderCount };
}

const rate = (amount: number, recommended: number) =>
  recommended > 0 ? Math.round((amount / recommended) * 100) : amount > 0 ? 100 : 0;

/** 마스터 항목마다 한 행. '현재'는 유지 증권만, '권유 포함'은 유지+권유 증권을 본다. 해지 증권은 빠진다. */
export function analyzeCoverage(
  policies: readonly InsurancePolicy[],
  master: readonly CoverageMasterItem[],
): CoverageAnalysisRow[] {
  const active = policies.filter((p) => p.status === PolicyStatus.ACTIVE);
  const withRecommended = policies.filter(
    (p) => p.status === PolicyStatus.ACTIVE || p.status === PolicyStatus.RECOMMENDED,
  );
  return master.map((item) => {
    const { totalAmount: currentAmount, matchedRiderCount } = aggregateCoverage(active, item);
    const { totalAmount: withRecommendedAmount } = aggregateCoverage(withRecommended, item);
    const diagnosis =
      currentAmount === 0
        ? DiagnosisStatus.UNSUBSCRIBED
        : currentAmount < item.recommendedAmount
          ? DiagnosisStatus.INSUFFICIENT
          : DiagnosisStatus.SUFFICIENT;
    return {
      standardCode: item.standardCode,
      categoryGroup: item.categoryGroup,
      standardName: item.standardName,
      calcMethod: item.calcMethod,
      recommendedAmount: item.recommendedAmount,
      currentAmount,
      withRecommendedAmount,
      shortageAmount: Math.max(0, item.recommendedAmount - currentAmount),
      achievementRate: rate(currentAmount, item.recommendedAmount),
      withRecommendedRate: rate(withRecommendedAmount, item.recommendedAmount),
      diagnosis,
      matchedRiderCount,
      isKeyReportItem: item.isKeyReportItem,
    };
  });
}

export interface PremiumSummary {
  activeCount: number;
  recommendedCount: number;
  terminatedCount: number;
  monthlyActiveTotal: number;
  monthlyRecommendedTotal: number;
}

export function summarizePremiums(policies: readonly InsurancePolicy[]): PremiumSummary {
  const sum = (status: PolicyStatus) =>
    policies.filter((p) => p.status === status).reduce((acc, p) => acc + p.monthlyPremium, 0);
  const count = (status: PolicyStatus) => policies.filter((p) => p.status === status).length;
  return {
    activeCount: count(PolicyStatus.ACTIVE),
    recommendedCount: count(PolicyStatus.RECOMMENDED),
    terminatedCount: count(PolicyStatus.TERMINATED),
    monthlyActiveTotal: sum(PolicyStatus.ACTIVE),
    monthlyRecommendedTotal: sum(PolicyStatus.RECOMMENDED),
  };
}
