import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { InlineNotice, PageHeader } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useGetCustomerQuery } from '../customers';
import { contractsOf, useCustomerSubmission } from '../unclaimed';
import { CoveragePanel } from './components/CoveragePanel';
import { runAnalysisFromContracts } from './model/analysis';

/** 보장분석. ?customer=<id> 면 그 고객의 링크 조회 결과(가진 보험)로 붙여 넣기 없이 분석한다 */
export function CoveragePage() {
  const [params] = useSearchParams();
  const customerId = params.get('customer') ?? '';
  const customer = useGetCustomerQuery({ id: customerId }, { skip: !customerId });
  const data = useCustomerSubmission(customerId);
  const sub = customerId && data.kind === 'ok' ? data.submission : null;
  const contracts = sub ? contractsOf(sub) : null;
  const initial = useMemo(
    () => (contracts ? runAnalysisFromContracts(contracts, customerId) : null),
    [contracts, customerId],
  );
  const waiting = customerId && (data.kind === 'loading' || customer.isLoading);
  return (
    <>
      <PageHeader title="보장분석" />
      {!customerId ? (
        <CoveragePanel />
      ) : waiting ? (
        <p role="status">고객 조회 결과를 여는 중…</p>
      ) : (
        <div className={page.stack}>
          {initial && sub ? (
            <p
              className={page.muted}
            >{`${customer.data?.name ?? ''} · 내보험다보여 ${sub.fetchedAt.slice(0, 10)} 조회 결과`}</p>
          ) : (
            <InlineNotice>
              {data.kind === 'error' ? data.message : '고객 링크로 조회하면 붙여 넣기 없이 분석합니다.'}
            </InlineNotice>
          )}
          <CoveragePanel key={initial ? 'customer' : 'blank'} initial={initial} />
        </div>
      )}
    </>
  );
}
