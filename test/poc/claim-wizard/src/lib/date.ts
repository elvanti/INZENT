const pad = (n: number) => String(n).padStart(2, '0');

/** 기기 현지 시각 기준 YYYY-MM-DD. toISOString() 은 UTC 라 한국 시간 자정~오전 9시에 전날이 나온다. */
export function localDateString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 기기 현지 시각 기준 HH:mm:ss */
export function localTimeString(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
