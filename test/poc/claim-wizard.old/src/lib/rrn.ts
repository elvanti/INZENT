// 주민등록번호에서 화면 표시·미성년 판정에 필요한 것만 다룬다(검증번호는 확인하지 않는다).
const RRN_RE = /^(\d{2})(\d{2})(\d{2})-?(\d)\d{6}$/;
const PHONE_RE = /^0\d{1,2}-?\d{3,4}-?\d{4}$/;

export const isRrnFormat = (s: string): boolean => RRN_RE.test(s.trim());
export const isPhoneFormat = (s: string): boolean => PHONE_RE.test(s.trim());

export interface BirthDate {
  year: number;
  month: number;
  day: number;
}

/** 뒷자리 첫 숫자로 세기를 정한다: 1·2·5·6 → 1900년대, 3·4·7·8 → 2000년대, 9·0 → 1800년대. */
export function birthDateFromRrn(rrn: string): BirthDate | null {
  const m = RRN_RE.exec(rrn.trim());
  if (!m) return null;
  const digit = Number(m[4]);
  const century = [1, 2, 5, 6].includes(digit) ? 1900 : [3, 4, 7, 8].includes(digit) ? 2000 : 1800;
  const year = century + Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  const real = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return real ? { year, month, day } : null;
}

/** 만 나이 */
export function ageOn(birth: BirthDate, today: Date): number {
  const hadBirthday =
    today.getMonth() + 1 > birth.month || (today.getMonth() + 1 === birth.month && today.getDate() >= birth.day);
  return today.getFullYear() - birth.year - (hadBirthday ? 0 : 1);
}

/** 민법상 미성년(만 19세 미만). 생년월일을 읽을 수 없으면 성인으로 본다. */
export function isMinorOn(rrn: string, today: Date): boolean {
  const birth = birthDateFromRrn(rrn);
  return birth !== null && ageOn(birth, today) < 19;
}

/** 화면 표시용: 뒷자리 첫 숫자까지만 보여 준다. 인쇄물에는 원문을 쓴다. */
export function maskRrn(rrn: string): string {
  const digits = rrn.replace(/\D/g, '');
  if (digits.length < 7) return rrn;
  return `${digits.slice(0, 6)}-${digits[6]}******`;
}
