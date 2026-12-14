import { sumMonth, type PerformanceContract } from '@inzent/shared';
import type { GetPerformanceSourcesApiResponse } from '../api';

/** API 계약 → 엔진 입력 */
export const toEngineContracts = (d: GetPerformanceSourcesApiResponse): PerformanceContract[] =>
  d.contracts.map((c) => ({
    ...c,
    insurerName: c.insurerName ?? undefined,
    productName: c.productName ?? undefined,
  }));

/** 한 사람의 그달 목표와 달성률(%). 목표를 안 정했으면 둘 다 null */
export function targetOf(d: GetPerformanceSourcesApiResponse, userId: string, month: string) {
  const target = d.targets.find((t) => t.userId === userId && t.month === month)?.premium ?? null;
  const mine = toEngineContracts(d).filter((c) => c.plannerUserId === userId);
  const rate = target === null ? null : Math.round((sumMonth(mine, month).completedPremium / target) * 100);
  return { target, rate };
}
