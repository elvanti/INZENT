// 화면의 '지금'(한국 시간). 엔진은 시간대 없는 현지 문자열을 받는다.
const KST_MS = 9 * 3_600_000;

/** 'YYYY-MM-DD' */
export const todayKst = (ms = Date.now()): string => new Date(ms + KST_MS).toISOString().slice(0, 10);
/** 'YYYY-MM-DDTHH:mm' */
export const nowKst = (ms = Date.now()): string => new Date(ms + KST_MS).toISOString().slice(0, 16);

/** 'YYYY-MM' 의 첫날·마지막 날 */
export function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}
export const monthLabel = (ym: string) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`;
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
