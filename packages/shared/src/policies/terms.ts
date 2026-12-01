// 보험 기간 코드(ref.code policy_end_term / policy_payment_term). 영문 키는 [제안]:
// yN = N년(1~30), aN = N세(50~100), whole = 종신, lump = 일시납, full = 전기납, custom = 직접입력.
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const YEARS = range(1, 30).map((n) => `y${n}`);
const AGES = range(50, 100).map((n) => `a${n}`);

export const POLICY_END_TERM_CODES: readonly string[] = Object.freeze([...YEARS, ...AGES, 'whole', 'custom']);
export const POLICY_PAYMENT_TERM_CODES: readonly string[] = Object.freeze([
  'lump',
  'full',
  ...YEARS,
  ...AGES,
  'custom',
]);

export type PolicyTerm =
  | { kind: 'years'; n: number }
  | { kind: 'age'; n: number }
  | { kind: 'whole' }
  | { kind: 'lump' }
  | { kind: 'full' }
  | { kind: 'custom' };

/** 코드 → 의미. 모르는 코드는 null. */
export function parsePolicyTerm(code: string): PolicyTerm | null {
  if (code === 'whole' || code === 'lump' || code === 'full' || code === 'custom') return { kind: code };
  const m = /^([ya])([1-9]\d{0,2})$/.exec(code);
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === 'y') return n <= 30 ? { kind: 'years', n } : null;
  return n >= 50 && n <= 100 ? { kind: 'age', n } : null;
}

export function policyTermLabel(code: string): string {
  const t = parsePolicyTerm(code);
  if (!t) return code;
  switch (t.kind) {
    case 'years':
      return `${t.n}년`;
    case 'age':
      return `${t.n}세`;
    case 'whole':
      return '종신';
    case 'lump':
      return '일시납';
    case 'full':
      return '전기납';
    default:
      return '직접입력';
  }
}

/**
 * 보험료 표기 → 원 단위 정수. '55,000' · '55000원' · '5.5만' · '12만 3천' · 숫자.
 * 음수·원 단위 소수·읽을 수 없는 글자는 null.
 */
export function parsePolicyPremium(input: string | number): number | null {
  if (typeof input === 'number') return Number.isSafeInteger(input) && input >= 0 ? input : null;
  // 단위(만·천·원) 둘레 공백만 지운다. 숫자 사이 공백('1 2')은 오타로 보고 거부.
  const s = input
    .trim()
    .replace(/\s*(만|천|원)\s*/g, '$1')
    .replace(/원$/, '');
  if (!s || /\s/.test(s)) return null;
  if (/^(\d{1,3}(,\d{3})+|\d+)$/.test(s)) {
    const n = Number(s.replaceAll(',', ''));
    return Number.isSafeInteger(n) ? n : null;
  }
  const m = /^(?:(\d+(?:\.\d+)?)만)?(?:(\d+(?:\.\d+)?)천)?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const exact = Number(m[1] ?? 0) * 10000 + Number(m[2] ?? 0) * 1000;
  const total = Math.round(exact * 1000) / 1000;
  // 원 단위 아래(0.00000001만 = 0.0001원)는 반올림해 0원으로 받지 않는다 — 부동소수 오차만 허용
  if (Math.abs(exact - Math.round(exact)) > 1e-6) return null;
  return Number.isSafeInteger(total) ? total : null;
}
