import page from '@inzent/ui/styles/page.module.css';
import { useGetCouponsQuery } from '../api';

/**
 * 조회 링크 창의 쿠폰 한 줄. 링크 1개(내보험다보여 + 심평원) = 1장이고, 고객이 조회를 끝내 제출할 때 빠진다.
 * 아직 열린 링크 몫은 잡혀 있으므로 새로 보낼 수 있는 수 = 몫 - 열린 링크.
 */
export function CouponLine() {
  const q = useGetCouponsQuery(undefined, { refetchOnMountOrArgChange: true });
  if (!q.data) return null;
  const { balance, reserved } = q.data;
  const free = Math.max(balance - reserved, 0);
  return (
    <p className={page.muted} aria-label="쿠폰">
      쿠폰 {balance}장{reserved ? ` · 보낸 링크 ${reserved}개에 잡힘` : ''} · 새로 보낼 수 있는 링크 {free}개
    </p>
  );
}
