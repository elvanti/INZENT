// 청구 맥락 파생(F09). 미성년 = 만 19세 미만(민법 제4조). 날짜는 'YYYY-MM-DD'.
import { kstDate, requireKstTime } from '../time/kst.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function ymd(s: unknown): [number, number, number] | null {
  const m = typeof s === 'string' ? DATE_RE.exec(s) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return [y, mo, d];
}

/** onDate 기준 만 나이. 생일 당일에 한 살 늘어난다(2월 29일생은 평년 3월 1일). 읽을 수 없거나 미래 생일이면 null. */
export function ageOnDate(birthDate: string, onDate: string): number | null {
  const b = ymd(birthDate);
  const o = ymd(onDate);
  if (!b || !o) return null;
  const age = o[0] - b[0] - (o[1] * 100 + o[2] < b[1] * 100 + b[2] ? 1 : 0);
  return age < 0 ? null : age;
}

export const CLAIM_MINOR_AGE_LIMIT = 19;

/**
 * 템플릿 contextKeys 중 고객 DB로 정할 수 있는 값. 사고일이 없으면 now의 한국 날짜 기준.
 * 생년월일·사고일을 읽을 수 없으면 값을 만들지 않는다(사용자가 직접 고르게).
 */
export function deriveClaimPrefillContext(input: {
  insuredBirthDate: string | null;
  accidentDate: string | null;
  now: string;
}): { insured_is_minor?: boolean } {
  const today = kstDate(requireKstTime(input.now));
  if (!input.insuredBirthDate) return {};
  const age = ageOnDate(input.insuredBirthDate, input.accidentDate ?? today);
  if (age === null) return {};
  return { insured_is_minor: age < CLAIM_MINOR_AGE_LIMIT };
}
