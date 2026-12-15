/** 전화·팩스 숫자를 보기 좋게(02-1234-5678, 010-1234-5678, 0504-263-4922). 모르는 모양은 그대로 */
export function formatPhone(d: string | null | undefined): string {
  if (!d) return '';
  if (d.startsWith('02')) return d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3');
  if (/^050\d/.test(d)) return d.replace(/^(\d{4})(\d{3,4})(\d{4})$/, '$1-$2-$3');
  return d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
}

/** 보험사 업권 짧은 이름(사번 카드의 태그) */
export const LINE_SHORT: Record<string, string> = { life: '생명', non_life: '손해' };
