// 예약·정기 발송 시각(bocare: 1회 예약 / 1·2·3·6개월 정기, 일·시(00~23)·분(5분 단위)).
const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export const MESSAGE_REPEAT_MONTHS = [1, 2, 3, 6] as const;
export type MessageRepeatMonths = (typeof MESSAGE_REPEAT_MONTHS)[number];

/** 예약은 지금부터 이 분 뒤 이후만. [제안] 벤더 접수·취소 여유. */
export const MESSAGE_RESERVE_MIN_LEAD_MINUTES = 10;
/** 예약은 이 날수 안까지만. [제안] */
export const MESSAGE_RESERVE_MAX_DAYS = 365;

export type MessageReservation =
  | { kind: 'now' }
  | { kind: 'once'; at: string }
  | { kind: 'repeat'; everyMonths: MessageRepeatMonths; day: number; time: string; startAt: string };

export type MessageReserveIssue =
  'invalid_time' | 'minute_step' | 'too_soon' | 'too_far' | 'invalid_day' | 'invalid_repeat';

const AT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function toMinutes(at: string): number | null {
  const m = AT_RE.exec(at);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo) || h > 23 || mi > 59) return null;
  return Date.UTC(y, mo - 1, d, h, mi) / 60_000;
}

/** 예약 점검. 지금 보내기는 항상 통과. */
export function checkMessageReservation(r: MessageReservation, now: string): MessageReserveIssue[] {
  if (r.kind === 'now') return [];
  const nowMin = toMinutes(now);
  if (nowMin === null) return ['invalid_time'];
  const issues: MessageReserveIssue[] = [];
  let first: string | undefined;
  if (r.kind === 'once') {
    if (toMinutes(r.at) === null) return ['invalid_time'];
    first = r.at;
  } else {
    if (!MESSAGE_REPEAT_MONTHS.includes(r.everyMonths)) issues.push('invalid_repeat');
    if (!Number.isInteger(r.day) || r.day < 1 || r.day > 31) issues.push('invalid_day');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) || toMinutes(r.startAt) === null) issues.push('invalid_time');
    if (issues.length > 0) return issues;
    first = nextMessageRepeats(r, now, 1)[0];
    if (first === undefined) return ['invalid_time'];
  }
  if (Number(first.slice(14, 16)) % 5 !== 0) issues.push('minute_step');
  const firstMin = toMinutes(first) as number;
  if (firstMin < nowMin + MESSAGE_RESERVE_MIN_LEAD_MINUTES) issues.push('too_soon');
  if (firstMin > nowMin + MESSAGE_RESERVE_MAX_DAYS * 24 * 60) issues.push('too_far');
  return issues;
}

/**
 * 정기 발송의 다음 시각들. startAt 이 든 달부터 everyMonths 마다 day 일 time 에 보낸다.
 * 그달에 day 일이 없으면 말일(31일 → 2월 28/29일). [제안] 지금(now) 이전 회차는 건너뛴다.
 */
export function nextMessageRepeats(
  r: { everyMonths: number; day: number; time: string; startAt: string },
  now: string,
  count: number,
): string[] {
  const s = AT_RE.exec(r.startAt);
  if (!s || !/^\d{2}:\d{2}$/.test(r.time) || r.day < 1 || r.day > 31 || r.everyMonths < 1) return [];
  const nowMin = toMinutes(now) ?? 0;
  const startMin = toMinutes(r.startAt) ?? 0;
  let y = Number(s[1]);
  let m = Number(s[2]);
  const out: string[] = [];
  for (let guard = 0; out.length < count && guard < 600; guard++) {
    const at = `${y}-${pad(m)}-${pad(Math.min(r.day, daysInMonth(y, m)))}T${r.time}`;
    const min = toMinutes(at);
    if (min !== null && min >= nowMin && min >= startMin) out.push(at);
    m += r.everyMonths;
    while (m > 12) {
      m -= 12;
      y++;
    }
  }
  return out;
}
