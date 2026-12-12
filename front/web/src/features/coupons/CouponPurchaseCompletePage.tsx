import { Link, Navigate, useLocation } from 'react-router';
import { Notice, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import styles from './components/purchase.module.css';
import { won } from './model/bundles';
import type { PurchaseResult } from './CouponPurchasePage';

/** 쿠폰 구매 완료. 구매 화면에서 넘어온 결과만 보여 주고, 주소로 바로 들어오면 구매 화면으로 */
export function CouponPurchaseCompletePage() {
  const result = useLocation().state as PurchaseResult | null;
  if (!result) return <Navigate to="/coupons" replace />;
  return (
    <>
      <PageHeader title="구매 완료" />
      <div className={page.stack}>
        <Notice tone="success" role="status">
          {result.bundleName}을 샀습니다. 지금 내 쿠폰은 {result.balance.toLocaleString('ko-KR')}장입니다.
        </Notice>
        <Panel title="구매 내역">
          <dl className={page.dl}>
            <div>
              <dt>상품</dt>
              <dd>{result.bundleName}</dd>
            </div>
            <div>
              <dt>결제 금액</dt>
              <dd>{won(result.amountKrw)}(부가세 포함)</dd>
            </div>
          </dl>
        </Panel>
        <div className={styles.actions}>
          <Link to="/coupons">쿠폰 구매로</Link>
          <Link to="/customers">고객 목록으로</Link>
        </div>
      </div>
    </>
  );
}
