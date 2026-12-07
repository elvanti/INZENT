// CODEF 응답 어댑터가 같이 쓰는 값 변환. 응답 값은 모두 문자열이다.

/** '20250310' → '2025-03-10' */
export const isoDate = (s: string): string => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/** '3,000,000' → 3000000. 빈 값·숫자가 아닌 값은 null. */
export function amount(s: string): number | null {
  const t = s.replace(/[,\s]/g, '');
  return /^\d+$/.test(t) ? Number(t) : null;
}
