const pad = (n: number) => String(n).padStart(2, '0');

/** 목록의 짧은 날짜(12.14). 읽을 수 없는 값은 '-' */
export function monthDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}
