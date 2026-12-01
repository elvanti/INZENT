// 날짜 계산(YYYY-MM-DD, 시간대 영향 없이 UTC 일 단위).

const DAY = 86_400_000;

export function toDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / DAY);
}

export function fromDay(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return fromDay(toDay(date) + n);
}

/** 달 단위로 더한다. 말일이 없으면 그 달 마지막 날(3/31 - 1개월 = 2/28). */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const total = y! * 12 + (m! - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return fromDay(Math.round(Date.UTC(ny, nm, Math.min(d!, last)) / DAY));
}

export function daysBetween(from: string, to: string): number {
  return toDay(to) - toDay(from);
}

export interface Interval {
  start: string;
  end: string;
}

export interface Chain extends Interval {
  /** 실제로 덮인 날 수(겹침 제외) */
  coveredDays: number;
  /** 시작~끝 날 수 */
  spanDays: number;
  /** 묶인 구간 수 */
  parts: number;
}

/** 구간들을 이어 붙인다. 앞 구간 끝과 다음 구간 시작 사이 빈 날이 gapDays 이하이면 한 덩어리. */
export function chainIntervals(intervals: readonly Interval[], gapDays: number): Chain[] {
  const sorted = [...intervals]
    .map((i) => [toDay(i.start), toDay(i.end)] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: { s: number; e: number; covered: number; parts: number; unionEnd: number }[] = [];
  for (const [s, e] of sorted) {
    const cur = out[out.length - 1];
    if (cur && s - cur.e - 1 <= gapDays) {
      // 겹치지 않는 새 날만 더한다.
      const newFrom = Math.max(s, cur.unionEnd + 1);
      if (e >= newFrom) cur.covered += e - newFrom + 1;
      cur.unionEnd = Math.max(cur.unionEnd, e);
      cur.e = Math.max(cur.e, e);
      cur.parts += 1;
    } else {
      out.push({ s, e, covered: e - s + 1, parts: 1, unionEnd: e });
    }
  }
  return out.map((c) => ({
    start: fromDay(c.s),
    end: fromDay(c.e),
    coveredDays: c.covered,
    spanDays: c.e - c.s + 1,
    parts: c.parts,
  }));
}

/** [a.start, a.end] 와 [b.start, b.end] 가 겹치는지(양끝 포함). */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.start <= b.end && b.start <= a.end;
}
