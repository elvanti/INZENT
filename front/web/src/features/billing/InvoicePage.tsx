import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { roleCan } from '@bozone/shared';
import { Button, Notice, PageHeader, Panel } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { selectActiveMembership } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';
import { ExampleNotice } from './components/ExampleNotice';
import styles from './components/billing.module.css';
import { billingPeriod, findPlan, firstInvoice, payable, won } from './model/plans';

export interface PaymentResult {
  planId: string;
  totalKrw: number;
  start: string;
  end: string;
}

/** 청구 내용 확인 → 결제 완료(/billing/complete). 결제 수단 입력·PG 호출은 N6 결정 뒤 */
export function InvoicePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const active = useAppSelector(selectActiveMembership);
  const plan = findPlan(params.get('plan'));
  if (!payable(plan)) return <Navigate to="/billing" replace />;
  const canPay = Boolean(active && roleCan(active.role, 'tenant.billing'));
  const inv = firstInvoice(plan);
  const period = billingPeriod(new Date());
  const pay = () =>
    navigate('/billing/complete', {
      replace: true,
      state: { planId: plan.id, totalKrw: inv.totalKrw, ...period } satisfies PaymentResult,
    });

  return (
    <>
      <PageHeader title="청구 내용 확인" description="결제할 금액과 이용 기간을 확인하세요." />
      <div className={page.stack}>
        <ExampleNotice />
        <Panel title="청구 내용">
          <dl className={page.dl}>
            <div>
              <dt>요금제</dt>
              <dd>{plan.name}</dd>
            </div>
            <div>
              <dt>이용 기간</dt>
              <dd>
                {period.start} ~ {period.end}
              </dd>
            </div>
            <div>
              <dt>청구 조직</dt>
              <dd>{active?.tenantName ?? '-'}</dd>
            </div>
          </dl>
        </Panel>
        <Panel title="결제 금액">
          <div className={page.tableWrap}>
            <table className={page.table}>
              <thead>
                <tr>
                  <th scope="col">항목</th>
                  <th scope="col" className={styles.amount}>
                    금액
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{plan.name} 월 요금</td>
                  <td className={styles.amount}>{won(plan.monthlyPriceKrw)}</td>
                </tr>
                <tr>
                  <td>공급가액</td>
                  <td className={styles.amount}>{won(inv.subtotalKrw)}</td>
                </tr>
                <tr>
                  <td>부가세(10%)</td>
                  <td className={styles.amount}>{won(inv.vatKrw)}</td>
                </tr>
                <tr className={styles.total}>
                  <th scope="row">합계</th>
                  <td className={styles.amount}>{won(inv.totalKrw)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className={page.note}>포함량을 넘긴 사용분은 다음 달 청구서에 더해집니다.</p>
        </Panel>
        {canPay ? null : <Notice>요금제 변경과 결제는 조직 소유자만 할 수 있습니다.</Notice>}
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => navigate(`/billing?plan=${plan.id}`)}>
            요금제 다시 고르기
          </Button>
          <Button disabled={!canPay} onClick={pay}>
            {won(inv.totalKrw)} 결제하기
          </Button>
        </div>
      </div>
    </>
  );
}
