// 고객 상세의 보장분석 결과(부족한 보장 카드·[보장분석 전체 보기]가 같이 쓴다).
import { useMemo } from 'react';
import { toLocalDateString } from '@yuzu/shared';
import { contractsOf, type CustomerSubmission } from '../unclaimed';
import {
  coverageContracts,
  runAnalysisFromContracts,
  type CoverageResult,
  type SavedPolicyLike,
} from './model/analysis';

/** 고객 링크로 받은 계약 + 저장한 증권 카드로 분석한다. 분석할 계약이 없으면 null */
export function useCoverageResult(
  customerId: string,
  data: CustomerSubmission,
  saved: readonly SavedPolicyLike[],
): CoverageResult | null {
  const linked = data.kind === 'ok' ? contractsOf(data.submission) : null;
  return useMemo(() => {
    const now = new Date();
    const contracts = coverageContracts(linked, saved, toLocalDateString(now));
    const r = runAnalysisFromContracts(contracts, customerId, now);
    return r.policies.length ? r : null;
  }, [linked, saved, customerId]);
}
