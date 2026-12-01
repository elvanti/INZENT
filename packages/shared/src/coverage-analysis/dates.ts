// 날짜 표기 정리와 납입금 계산. 오늘 날짜는 항상 인자로 받는다(테스트·서버 시간대와 무관하게).

const DATE_RE = /(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/;

const pad = (n: number) => String(n).padStart(2, '0');

function daysInMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate();
}

/** '2024.02.23', '2024년 2월 3일' 등 → 'YYYY-MM-DD'. 없는 날짜(2월 30일 등)나 형식이 아니면 null. */
export function normalizeDate(raw: string): string | null {
  const m = DATE_RE.exec(raw);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** 기기 현지 시각 기준 'YYYY-MM-DD'. */
export function toLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * 가입일부터 오늘까지 낸 월 보험료 횟수. 가입일에 첫 회를 내고, 이후 매달 같은 날(그달에 그날이 없으면 말일) 낸다.
 * 가입일이 오늘보다 뒤이거나 날짜가 아니면 0.
 */
export function countPaidMonths(startDate: string, today: Date): number {
  const start = normalizeDate(startDate);
  if (!start) return 0;
  const [sy, sm, sd] = start.split('-').map(Number) as [number, number, number];
  const ty = today.getFullYear();
  const tm = today.getMonth() + 1;
  const td = today.getDate();
  const monthsBetween = (ty - sy) * 12 + (tm - sm);
  if (monthsBetween < 0) return 0;
  const dueDay = Math.min(sd, daysInMonth(ty, tm));
  return monthsBetween + (td >= dueDay ? 1 : 0);
}

export interface PolicyPayments {
  /** 지금까지 낸 횟수(총 납입 횟수를 넘지 않는다). */
  paidMonths: number;
  /** 지금까지 낸 금액. */
  paidAmount: number;
  /** 앞으로 낼 금액. */
  remainingAmount: number;
}

/**
 * 납입금 계산. 총 납입 횟수 = 납입년수 × 12.
 * 낸 금액 = 월보험료 × 낸 횟수, 남은 금액 = 월보험료 × 총 횟수 − 낸 금액.
 */
export function calculatePolicyPayments(
  startDate: string,
  paymentYears: number,
  monthlyPremium: number,
  today: Date,
): PolicyPayments {
  const monthly = Number.isFinite(monthlyPremium) ? Math.max(0, Math.round(monthlyPremium)) : 0;
  const years = Number.isFinite(paymentYears) ? Math.max(0, Math.round(paymentYears)) : 0;
  const totalMonths = years * 12;
  const paidMonths = Math.min(totalMonths, countPaidMonths(startDate, today));
  const paidAmount = monthly * paidMonths;
  return { paidMonths, paidAmount, remainingAmount: monthly * totalMonths - paidAmount };
}
