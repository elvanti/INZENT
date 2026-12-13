import { Link } from 'react-router';
import { Button } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { selectActiveMembership } from '../../../state/sessionSlice';
import { useAppSelector } from '../../../state/store';
import { useGetCouponsQuery, useTestChargeCouponsMutation } from '../api';
import { canBuyCoupons } from '../model/bundles';

/** 테스트 충전 한 번에 채우는 장수(서버 최대 1000) */
export const TEST_CHARGE_QTY = 1;

/**
 * 조회 링크 창의 쿠폰 한 줄. 링크 1개(내보험다보여 + 심평원) = 1장이고, 고객이 조회를 끝내 제출할 때 빠진다.
 * 아직 열린 링크 몫은 잡혀 있으므로 새로 보낼 수 있는 수 = 몫 - 열린 링크.
 * 새로 보낼 수 있는 링크가 0개면 살 수 있는 사람에게 [쿠폰 구매](/coupons) 링크를 보인다.
 * 개발·스테이징(서버가 testCharge 를 알려 줄 때)에는 테스트 충전 버튼도 보인다.
 */
export function CouponLine() {
  const q = useGetCouponsQuery(undefined, { refetchOnMountOrArgChange: true });
  const [charge, charging] = useTestChargeCouponsMutation();
  const role = useAppSelector(selectActiveMembership)?.role;
  if (!q.data) return null;
  const { balance, reserved, testCharge } = q.data;
  const free = Math.max(balance - reserved, 0);
  return (
    <div className={page.row}>
      <p className={page.muted} aria-label="쿠폰">
        쿠폰 {balance}장{reserved ? ` · 보낸 링크 ${reserved}개에 잡힘` : ''} · 새로 보낼 수 있는 링크 {free}개
      </p>
      {free === 0 && canBuyCoupons(role) ? <Link to="/coupons">쿠폰 구매</Link> : null}
      {testCharge ? (
        <Button
          variant="secondary"
          loading={charging.isLoading}
          onClick={() => void charge({ body: { quantity: TEST_CHARGE_QTY } })}
        >
          테스트 충전 {TEST_CHARGE_QTY}장
        </Button>
      ) : null}
      {charging.isError ? (
        <p className={page.error} role="alert">
          {errorOf(charging.error).message}
        </p>
      ) : null}
    </div>
  );
}
