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

/** 같은 날 두 현지 시각('YYYY-MM-DDTHH:mm')의 차이를 '20분 뒤'·'2시간 뒤'·'지금'·'30분 전'으로(오늘 상담 카드) */
export function relativeTime(at: string, now: string): string {
  const minutes = Math.round((Date.parse(`${at}:00Z`) - Date.parse(`${now}:00Z`)) / 60_000);
  const abs = Math.abs(minutes);
  if (abs < 1) return '지금';
  // 시안 08: '20분 뒤'·'3시간 50분 뒤'·'6시간 뒤'
  const amount = abs < 60 ? `${abs}분` : `${Math.floor(abs / 60)}시간${abs % 60 ? ` ${abs % 60}분` : ''}`;
  return minutes > 0 ? `${amount} 뒤` : `${amount} 전`;
}
