// CODEF 응답 어댑터가 같이 쓰는 값 변환. 응답 값은 모두 문자열이다.

/** '20250310' → '2025-03-10' */
export const isoDate = (s: string): string => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/** '3,000,000' → 3000000. 빈 값·숫자가 아닌 값은 null. */
export function amount(s: string): number | null {
  const t = s.replace(/[,\s]/g, '');
  return /^\d+$/.test(t) ? Number(t) : null;
}

/** 살아 있는 계약·특약 상태: 정상·유지·계약부활, 보험료만 끝난 납입완료·납입면제. 빈 상태는 정상으로 본다(가입내역·미청구 공통) */
export const isActiveStatus = (status: string) =>
  status.trim() === '' || /정상|유지|부활|납입완료|납입면제/.test(status);
