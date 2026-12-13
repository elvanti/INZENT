// 쿠폰 구매 화면 표시 도우미. 가격은 서버(ref.coupon_bundle)가 정하고 여기서는 보이기만 한다.
import { errorOf } from '../../../platform/api/errors';

/** 쿠폰을 가질 수 있는(살 수 있는) 역할. DB coupon_member_ok 와 같다 */
const CAN_BUY = ['owner', 'admin', 'team_lead', 'planner'];
export const canBuyCoupons = (role: string | undefined) => Boolean(role && CAN_BUY.includes(role));

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 1장 값(원 미만 버림) */
export const perCoupon = (priceKrw: number, quantity: number) => Math.floor(priceKrw / quantity);

/** 구매 실패 문구. 5xx 는 서버가 code 를 가리므로 상태 번호로 나눈다(503 = 결제 준비 중) */
export function purchaseErrorText(e: unknown): string {
  const { status, message } = errorOf(e);
  if (status === 503) return '결제 준비 중입니다. 조금만 기다려 주세요.';
  return message;
}

/** 'YYYY-MM-DDTHH:MM:SSZ' → 한국 시각 'YYYY.MM.DD HH:MM' */
export function paidText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${v('year')}.${v('month')}.${v('day')} ${v('hour')}:${v('minute')}`;
}
