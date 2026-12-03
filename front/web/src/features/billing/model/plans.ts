// 결제 화면용 요금제·청구 계산. 요금·포함량·PG 가 정해지지 않아(N6) 아래 요금제는 화면 확인용 예시다.
// shortcut: 예시 값을 코드에 둔다, ref.plan 읽기 API가 생기면 그 응답으로 바꾼다.
import { draftUsageInvoice, USAGE_KINDS, type UsageKind } from '@bozone/shared';

export interface Plan {
  id: string;
  name: string;
  /** 월 요금(원, 부가세 별도). null 이면 상담 후 계약(카드 결제 대상 아님) */
  monthlyPriceKrw: number | null;
  /** 좌석(구성원) 수 한도. null 이면 제한 없음 */
  seatLimit: number | null;
  /** 월 포함량. 없는 종류는 무제한 */
  included: Partial<Record<UsageKind, number>>;
  summary: string;
}

export const PLANS: readonly Plan[] = [
  {
    id: 'basic',
    name: '베이직',
    monthlyPriceKrw: 19_000,
    seatLimit: 1,
    included: { fax_page: 100, sms: 200 },
    summary: '혼자 일하는 설계사',
  },
  {
    id: 'team',
    name: '팀',
    monthlyPriceKrw: 49_000,
    seatLimit: 5,
    included: { fax_page: 500, sms: 1_000 },
    summary: '보조자·설계사가 함께 쓰는 사무소',
  },
  {
    id: 'enterprise',
    name: '기관',
    monthlyPriceKrw: null,
    seatLimit: null,
    included: {},
    summary: '지점·GA 단위 계약',
  },
];

export const USAGE_LABEL: Record<UsageKind, string> = {
  fax_page: '팩스',
  sms: '문자(SMS)',
  lms: '장문 문자(LMS)',
  alimtalk: '알림톡',
  storage_gb_day: '저장 공간',
  ocr_page: '문서 인식',
};
const USAGE_UNIT: Record<UsageKind, string> = {
  fax_page: '장',
  sms: '건',
  lms: '건',
  alimtalk: '건',
  storage_gb_day: 'GB·일',
  ocr_page: '장',
};

export const findPlan = (id: string | null) => PLANS.find((p) => p.id === id);
export const payable = (p: Plan | undefined): p is Plan & { monthlyPriceKrw: number } => p?.monthlyPriceKrw != null;
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 요금제 한 줄 설명: 좌석·포함량 */
export function planFeatures(p: Plan): string[] {
  return [
    p.seatLimit === null ? '구성원 제한 없음' : `구성원 ${p.seatLimit}명`,
    ...Object.entries(p.included).map(
      ([k, n]) => `${USAGE_LABEL[k as UsageKind]} 월 ${n.toLocaleString('ko-KR')}${USAGE_UNIT[k as UsageKind]}`,
    ),
  ];
}

/** 이용 기간: 결제일부터 한 달(다음 달 같은 날 전날까지). 날짜는 YYYY-MM-DD */
export function billingPeriod(today: Date): { start: string; end: string } {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const end = new Date(today.getFullYear(), today.getMonth() + 1, today.getDate() - 1);
  // 1월 31일 → 2월 말일처럼 다음 달에 같은 날이 없으면 그 달 말일까지
  const lastOfNext = new Date(today.getFullYear(), today.getMonth() + 2, 0);
  return { start: iso(today), end: iso(end > lastOfNext ? lastOfNext : end) };
}

/** 첫 달 청구서: 월 요금 + 부가세(사용량이 아직 없으므로 초과분 없음) */
export function firstInvoice(p: Plan & { monthlyPriceKrw: number }) {
  const net = Object.fromEntries(USAGE_KINDS.map((k) => [k, 0])) as Record<UsageKind, number>;
  return draftUsageInvoice({ net, monthlyPriceKrw: p.monthlyPriceKrw, limits: p.included, overagePriceKrw: {} });
}
