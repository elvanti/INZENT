// 시각 해석: Z·±hh:mm이 있으면 그대로, 없으면 한국 시간(+09:00). 날짜만이면 그날 0시. 형식·범위 오류는 NaN.
// 동의 엔진(consents, PR #17)의 parseConsentTime과 같은 규칙. 둘 다 병합되면 공용 모듈로 합친다.
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?(Z|[+-]\d{2}:\d{2})?$/;
const KST_MINUTES = 9 * 60;

export function parseSigningTime(iso: string | null | undefined): number {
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

/** now를 읽을 수 없으면 RangeError. */
export function requireSigningNow(now: string): number {
  const n = parseSigningTime(now);
  if (Number.isNaN(n)) throw new RangeError(`읽을 수 없는 기준 시각: ${now}`);
  return n;
}
