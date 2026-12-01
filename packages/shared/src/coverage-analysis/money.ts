// 한글 금액 표기 ↔ 원 단위 정수.

const BIG_UNITS = [
  ['억', 100_000_000],
  ['만', 10_000],
] as const;
const SMALL_UNITS: Record<string, number> = { 천: 1000, 백: 100, 십: 10 };

/** 만 미만 덩어리('5000', '9천', '2천5백', '천')를 숫자로. 읽을 수 없으면 null. */
function parseChunk(chunk: string): number | null {
  if (chunk === '') return null;
  if (/^\d+(?:\.\d+)?$/.test(chunk)) return Number(chunk);
  let sum = 0;
  let rest = chunk;
  const unitRe = /^(\d+(?:\.\d+)?)?([천백십])/;
  for (let m = unitRe.exec(rest); m; m = unitRe.exec(rest)) {
    sum += (m[1] === undefined ? 1 : Number(m[1])) * (SMALL_UNITS[m[2] as string] as number);
    rest = rest.slice(m[0].length);
  }
  if (rest === '') return sum;
  if (/^\d+(?:\.\d+)?$/.test(rest)) return sum + Number(rest);
  return null;
}

/**
 * 한글 금액 표기를 원 단위 정수로 바꾼다. 읽을 수 없으면 null.
 * 예: '1억원' → 100000000, '5,000만원' → 50000000, '1만9천원' → 19000, '38140원' → 38140, '1.5억' → 150000000
 */
export function parseKoreanAmount(raw: string): number | null {
  // 'n원' 뒤의 꼬리('원 (월납)' 등)는 버린다.
  const s = raw.replace(/[,\s]/g, '').replace(/원.*$/, '');
  if (s === '') return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(Number(s));

  let total = 0;
  let rest = s;
  for (const [unit, value] of BIG_UNITS) {
    const at = rest.indexOf(unit);
    if (at < 0) continue;
    const head = rest.slice(0, at);
    // '만원'처럼 앞에 숫자가 없으면 1로 본다.
    const n = head === '' ? 1 : parseChunk(head);
    if (n === null) return null;
    total += n * value;
    rest = rest.slice(at + 1);
  }
  if (rest !== '') {
    const n = parseChunk(rest);
    if (n === null) return null;
    total += n;
  }
  return Math.round(total);
}

/** 화면용 한글 금액. 예: 120000000 → '1억 2,000만원', 19000 → '1만 9,000원', 38140 → '3만 8,140원'. */
export function formatKoreanWon(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '0원';
  const abs = Math.abs(Math.round(amount));
  const sign = amount < 0 ? '-' : '';
  if (abs < 10_000) return `${sign}${abs.toLocaleString('ko-KR')}원`;

  const eok = Math.floor(abs / 100_000_000);
  const man = Math.floor((abs % 100_000_000) / 10_000);
  const won = abs % 10_000;
  const parts: string[] = [];
  if (eok > 0) parts.push(`${eok.toLocaleString('ko-KR')}억`);
  if (man > 0) parts.push(`${man.toLocaleString('ko-KR')}만`);
  if (won > 0) parts.push(won.toLocaleString('ko-KR'));
  return `${sign}${parts.join(' ')}원`;
}

/** 원 단위 그대로 콤마 표기. 예: 38140 → '38,140원'. */
export function formatExactWon(amount: number): string {
  if (!Number.isFinite(amount)) return '0원';
  return `${Math.round(amount).toLocaleString('ko-KR')}원`;
}
