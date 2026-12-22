import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Notice, PageHeader, Panel, RadioGroup } from '@inzent/ui';
import listStyles from '@inzent/ui/styles/list.module.css';
import page from '@inzent/ui/styles/page.module.css';
import { selectActiveMembership } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';
import {
  useGetCouponBundlesQuery,
  useGetCouponOrdersQuery,
  useGetCouponsQuery,
  usePurchaseCouponsMutation,
} from './api';
import styles from './components/purchase.module.css';
import { CouponDevSendSection } from './components/CouponDevSendSection';
import { canBuyCoupons, paidText, perCoupon, purchaseErrorText, won } from './model/bundles';

export interface PurchaseResult {
  bundleName: string;
  quantity: number;
  amountKrw: number;
  balance: number;
}

/**
 * 쿠폰 개인 구매(/coupons, 2026-12-12 사용자 결정. 구독 결제(/billing)와 따로). 묶음을 골라 내 몫에 채운다. 쿠폰 1장 = 고객 인증 링크 1개.
 * 결제는 나중에 토스페이먼츠로 붙인다. 그 전에는 개발·스테이징만 시험 결제(실제 결제 없음)로 통과하고 운영은 살 수 없다.
 */
export function CouponPurchasePage() {
  const navigate = useNavigate();
  const active = useAppSelector(selectActiveMembership);
  const canBuy = canBuyCoupons(active?.role);
  const bundles = useGetCouponBundlesQuery();
  const coupons = useGetCouponsQuery(undefined, { refetchOnMountOrArgChange: true });
  const orders = useGetCouponOrdersQuery();
  const [purchase, buying] = usePurchaseCouponsMutation();
  const [bundleId, setBundleId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const items = bundles.data?.items ?? [];
  const chosen = items.find((b) => b.id === bundleId);
  const testPayment = bundles.data?.payment === 'test';

  useEffect(() => {
    if (!bundleId && items[0]) setBundleId(items[0].id);
  }, [bundleId, items]);

  const buy = async () => {
    if (!chosen) return;
    setError(null);
    try {
      const r = await purchase({ body: { bundleId: chosen.id } }).unwrap();
      navigate('/coupons/complete', {
        replace: true,
        state: {
          bundleName: chosen.name,
          quantity: chosen.quantity,
          amountKrw: chosen.priceKrw,
          balance: r.balance,
        } satisfies PurchaseResult,
      });
    } catch (e) {
      setError(purchaseErrorText(e));
    }
  };

  return (
    <>
      <PageHeader
        title="쿠폰 구매"
        description="쿠폰 1장으로 고객 인증 링크 1개(가입 보험 + 심평원 조회)를 보냅니다. 산 쿠폰은 내 몫에 들어가고 유효기간이 없습니다."
      />
      <div className={page.stack}>
        {bundles.data ? (
          testPayment ? (
            <Notice tone="warning">시험 결제입니다(개발·스테이징). 실제로 결제되지 않고 쿠폰만 들어옵니다.</Notice>
          ) : (
            <Notice>결제 준비 중입니다. 결제가 열리면 여기서 바로 살 수 있습니다.</Notice>
          )
        ) : null}
        {coupons.data ? (
          <p className={page.muted}>지금 내 쿠폰 {coupons.data.balance.toLocaleString('ko-KR')}장</p>
        ) : null}
        <Panel title="상품">
          {items.length ? (
            <RadioGroup
              legend="상품 고르기"
              value={bundleId}
              onValueChange={setBundleId}
              options={items.map((b) => ({
                value: b.id,
                label: (
                  <span className={styles.planHead}>
                    <span className={styles.planName}>{b.name}</span>
                    <span className={styles.price}>
                      {won(b.priceKrw)} · 1장 {won(perCoupon(b.priceKrw, b.quantity))}
                    </span>
                  </span>
                ),
              }))}
            />
          ) : (
            <p className={page.muted}>
              {bundles.isError
                ? '상품을 불러오지 못했습니다.'
                : bundles.data
                  ? '판매 중인 상품이 없습니다.'
                  : '불러오는 중…'}
            </p>
          )}
          <p className={page.note}>가격은 부가세 포함입니다.</p>
        </Panel>
        {canBuy ? null : <Notice>쿠폰은 대표·관리자·팀장·설계사가 살 수 있습니다.</Notice>}
        {error ? (
          <p className={page.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button loading={buying.isLoading} disabled={!canBuy || !chosen || !testPayment} onClick={() => void buy()}>
            {chosen ? `${won(chosen.priceKrw)} 결제하기` : '결제하기'}
          </Button>
        </div>
        {coupons.data?.devSend ? <CouponDevSendSection /> : null}
        <Panel title="구매 내역">
          {orders.data?.items.length ? (
            <div className={page.tableWrap}>
              <table className={listStyles.table}>
                <thead>
                  <tr>
                    <th scope="col">일시</th>
                    <th scope="col">상품</th>
                    <th scope="col" className={styles.amount}>
                      금액
                    </th>
                    <th scope="col">결제</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.data.items.map((o) => (
                    <tr key={o.id}>
                      <td>{paidText(o.paidAt)}</td>
                      <td>{o.bundleName}</td>
                      <td className={styles.amount}>{won(o.amountKrw)}</td>
                      <td>{o.payment === 'test' ? '시험 결제' : o.payment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={page.muted}>
              {orders.isError ? '구매 내역을 불러오지 못했습니다.' : '아직 산 쿠폰이 없습니다.'}
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}
