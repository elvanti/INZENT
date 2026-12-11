import { useMemo } from 'react';
import { InlineNotice } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { contractsOf, type CustomerSubmission } from '../unclaimed';
import { CoveragePanel } from './components/CoveragePanel';
import { runAnalysisFromContracts } from './model/analysis';

/**
 * 고객 상세 [보장분석] 탭(2026-12-11 사용자 요청)과 /coverage?customer=<id> 가 같이 쓴다.
 * 고객 링크 조회 결과(가진 보험)가 있으면 그것으로 먼저 분석하고, 없으면 증권 텍스트를 붙여 넣어 분석한다.
 * 링크 오류는 부르는 쪽이 알린다(고객 상세는 탭 묶음이 한 번만).
 */
export function CoverageTab({
  customerId,
  data,
  name,
}: {
  customerId: string;
  data: CustomerSubmission;
  name?: string;
}) {
  const sub = data.kind === 'ok' ? data.submission : null;
  const initial = useMemo(() => {
    const contracts = sub ? contractsOf(sub) : null;
    return contracts ? runAnalysisFromContracts(contracts, customerId) : null;
  }, [sub, customerId]);
  if (data.kind === 'loading') return <p role="status">고객 조회 결과를 여는 중…</p>;
  return (
    <div className={page.stack}>
      {initial && sub ? (
        <p
          className={page.muted}
        >{`${name ? `${name} · ` : ''}내보험다보여 ${sub.fetchedAt.slice(0, 10)} 조회 결과`}</p>
      ) : (
        <InlineNotice>고객 링크로 조회하면 붙여 넣기 없이 분석합니다.</InlineNotice>
      )}
      <CoveragePanel key={initial ? 'customer' : 'blank'} initial={initial} />
    </div>
  );
}
