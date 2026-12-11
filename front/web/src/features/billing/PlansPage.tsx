import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { roleCan } from '@inzent/shared';
import { Button, Notice, PageHeader, Panel, RadioGroup } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { selectActiveMembership } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';
import { ExampleNotice } from './components/ExampleNotice';
import styles from './components/billing.module.css';
import { findPlan, payable, PLANS, planFeatures, won } from './model/plans';

/** 요금제 선택 → 청구 내용 확인(/billing/invoice) */
export function PlansPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const active = useAppSelector(selectActiveMembership);
  const canPay = Boolean(active && roleCan(active.role, 'tenant.billing'));
  const initial = findPlan(params.get('plan'));
  const [planId, setPlanId] = useState(payable(initial) ? initial.id : 'team');

  return (
    <>
      <PageHeader title="요금제 선택" description="조직에서 쓸 요금제를 고르세요. 가격은 부가세 별도입니다." />
      <div className={page.stack}>
        <ExampleNotice />
        <Panel title="요금제">
          <RadioGroup
            legend="요금제 고르기"
            value={planId}
            onValueChange={setPlanId}
            options={PLANS.map((p) => ({
              value: p.id,
              disabled: !payable(p),
              label: (
                <>
                  <span className={styles.planHead}>
                    <span className={styles.planName}>{p.name}</span>
                    <span className={styles.price}>
                      {p.monthlyPriceKrw === null ? '상담 후 계약' : `월 ${won(p.monthlyPriceKrw)}`}
                    </span>
                  </span>
                  <span className={page.note}>
                    {p.summary} · {planFeatures(p).join(' · ')}
                  </span>
                </>
              ),
            }))}
          />
          <p className={page.note}>기관 요금제는 카드 결제가 아니라 별도 계약으로 진행합니다.</p>
        </Panel>
        {canPay ? null : <Notice>요금제 변경과 결제는 조직 대표자만 할 수 있습니다.</Notice>}
        <div className={styles.actions}>
          <Button disabled={!canPay} onClick={() => navigate(`/billing/invoice?plan=${planId}`)}>
            다음
          </Button>
        </div>
      </div>
    </>
  );
}
