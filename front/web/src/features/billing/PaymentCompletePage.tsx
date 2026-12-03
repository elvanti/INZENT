import { Link, Navigate, useLocation } from 'react-router';
import { Notice, PageHeader, Panel } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { ExampleNotice } from './components/ExampleNotice';
import styles from './components/billing.module.css';
import { findPlan, won } from './model/plans';
import type { PaymentResult } from './InvoicePage';

/** 결제 완료. 청구 확인 화면에서 넘어온 결과만 보여 주고, 주소로 바로 들어오면 요금제 선택으로 */
export function PaymentCompletePage() {
  const result = useLocation().state as PaymentResult | null;
  const plan = findPlan(result?.planId ?? null);
  if (!result || !plan) return <Navigate to="/billing" replace />;
  return (
    <>
      <PageHeader title="결제 완료" />
      <div className={page.stack}>
        <ExampleNotice />
        <Notice tone="success" role="status">
          {plan.name} 요금제 결제가 끝났습니다. 바로 이용할 수 있습니다.
        </Notice>
        <Panel title="결제 내역">
          <dl className={page.dl}>
            <div>
              <dt>요금제</dt>
              <dd>{plan.name}</dd>
            </div>
            <div>
              <dt>결제 금액</dt>
              <dd>{won(result.totalKrw)}(부가세 포함)</dd>
            </div>
            <div>
              <dt>이용 기간</dt>
              <dd>
                {result.start} ~ {result.end}
              </dd>
            </div>
          </dl>
        </Panel>
        <div className={styles.actions}>
          <Link to="/">홈으로</Link>
        </div>
      </div>
    </>
  );
}
