// 공용 시각 해석(내부용). 여러 엔진 브랜치에 같은 내용으로 들어가므로 이 파일을 고치면 모든 브랜치에서 같이 고친다.
// 규칙: Z·±hh:mm이 있으면 그대로, 없으면 한국 시간(+09:00). 날짜만이면 그날 0시. 형식·범위 오류는 NaN.
// (consents #17 parseConsentTime, signing-links #18 parseSigningTime과 같은 규칙 — 병합 후 이 파일로 합친다.)
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?(Z|[+-]\d{2}:\d{2})?$/;
const KST_MINUTES = 9 * 60;

export function parseKstTime(iso: unknown): number {
  const m = typeof iso === 'string' ? TIME_RE.exec(iso) : null;
  if (!m) return NaN;
  const [y, mo, d, h = 0, mi = 0, s = 0] = m
    .slice(1, 7)
    .map((v) => (v === undefined ? undefined : Number(v))) as number[];
  const ms = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
  const local = Date.UTC(y!, mo! - 1, d!, h, mi, s, ms);
  const back = new Date(local);
  if (
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() !== mo! - 1 ||
    back.getUTCDate() !== d ||
    h > 23 ||
    mi > 59 ||
    s > 59
  ) {
    return NaN;
  }
  const zone = m[8];
  let offset = KST_MINUTES;
  if (zone === 'Z') offset = 0;
  else if (zone) {
    const [oh, om] = zone.slice(1).split(':').map(Number) as [number, number];
    if (oh > 23 || om > 59) return NaN;
    offset = (zone.startsWith('-') ? -1 : 1) * (oh * 60 + om);
  }
  return local - offset * 60_000;
}

/** 읽을 수 없으면 RangeError. 기준 시각(now)용. */
export function requireKstTime(iso: string, what = '기준 시각'): number {
  const n = parseKstTime(iso);
  if (Number.isNaN(n)) throw new RangeError(`읽을 수 없는 ${what}: ${iso}`);
  return n;
}

/** 한국 시간 기준 날짜(YYYY-MM-DD). */
export function kstDate(ms: number): string {
  return new Date(ms + KST_MINUTES * 60_000).toISOString().slice(0, 10);
}
