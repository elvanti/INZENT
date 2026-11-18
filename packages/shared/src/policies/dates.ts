// 만기일·납입 종료일. 날짜는 'YYYY-MM-DD'. 계산할 수 없으면 null(호출자가 '알 수 없음'으로 다룬다).
import { parsePolicyTerm } from './terms.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isPolicyDate(s: unknown): s is string {
  const m = typeof s === 'string' ? DATE_RE.exec(s) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** 날짜 + N년. 2월 29일이 평년에 닿으면 2월 28일. */
export function addYearsToDate(date: string, years: number): string | null {
  if (!isPolicyDate(date) || !Number.isSafeInteger(years)) return null;
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const ty = y + years;
  const last = new Date(Date.UTC(ty, m, 0)).getUTCDate();
  return `${String(ty).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export interface PolicyTermInput {
  contractDate: string | null;
  endTermCode: string | null;
  paymentTermCode: string | null;
}

function termDate(code: string | null, contractDate: string | null, insuredBirthDate: string | null): string | null {
  const t = code ? parsePolicyTerm(code) : null;
  if (!t || !contractDate || !isPolicyDate(contractDate)) return null;
  if (t.kind === 'years') return addYearsToDate(contractDate, t.n);
  if (t.kind === 'age') return insuredBirthDate ? addYearsToDate(insuredBirthDate, t.n) : null;
  return null;
}

/** 만기일. N년 = 계약일 + N년, N세 = 피보험자가 만 N세 되는 생일 [제안], 종신·직접입력 = null. */
export function policyMaturityDate(p: PolicyTermInput, insuredBirthDate: string | null): string | null {
  return termDate(p.endTermCode, p.contractDate, insuredBirthDate);
}

/** 납입 종료일. 일시납 = 계약일, 전기납 = 만기일, 그 외 만기와 같은 방식. */
export function policyPaymentEndDate(p: PolicyTermInput, insuredBirthDate: string | null): string | null {
  const t = p.paymentTermCode ? parsePolicyTerm(p.paymentTermCode) : null;
  if (!t || !p.contractDate || !isPolicyDate(p.contractDate)) return null;
  if (t.kind === 'lump') return p.contractDate;
  if (t.kind === 'full') return policyMaturityDate(p, insuredBirthDate);
  return termDate(p.paymentTermCode, p.contractDate, insuredBirthDate);
}
