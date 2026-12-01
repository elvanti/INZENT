// 입력값 정리: 이름·전화번호·생년월일, 주민번호 앞6+뒤1 에서 생년월일·성별 유도.
import { normalizeDate } from '../coverage-analysis/dates.js';
import type { Gender } from './types.js';

/** 앞뒤 공백 제거, 연속 공백 하나로, 유니코드 NFC. 빈 값이면 ''. */
export function normalizeName(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** 빈 문자열·공백만 있는 값을 null 로. */
export function emptyToNull(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const t = raw.trim();
  return t === '' ? null : t;
}

/**
 * 전화번호를 숫자만 남긴다(`010-1234-5678` → `01012345678`). 국가번호 +82 / 82 로 시작하면 0 으로 바꾼다.
 * 숫자가 하나도 없으면 null. 형식이 맞는지는 isValidPhone 으로 따로 본다.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits === '') return null;
  if (/^\s*\+?82/.test(raw) && digits.startsWith('82')) {
    digits = digits.slice(2);
    if (!digits.startsWith('0')) digits = `0${digits}`;
  }
  return digits;
}

/** 국내 번호(0 으로 시작, 9~11자리). 휴대전화·지역번호·1588 류 대표번호(8자리)를 받는다. */
export function isValidPhone(digits: string): boolean {
  return /^0\d{8,10}$/.test(digits) || /^1[5-9]\d{6}$/.test(digits);
}

/** 숫자만 있는 번호를 보기 좋게 끊는다. 모르는 모양이면 그대로. */
export function formatPhone(digits: string): string {
  if (/^02\d{7,8}$/.test(digits)) {
    return `02-${digits.slice(2, -4)}-${digits.slice(-4)}`;
  }
  if (/^0\d{9,10}$/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, -4)}-${digits.slice(-4)}`;
  }
  if (/^1\d{7}$/.test(digits)) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return digits;
}

/** '1990-01-01', '1990.1.1', '1990년 1월 1일', '19900101' → 'YYYY-MM-DD'. 없는 날짜면 null. */
export function normalizeBirthDate(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const t = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (compact) return normalizeDate(`${compact[1]}-${compact[2]}-${compact[3]}`);
  return normalizeDate(t);
}

export interface RrnDerived {
  birthDate: string;
  gender: Gender;
  /** 뒤1이 5~8이면 외국인 등록번호. */
  foreigner: boolean;
}

/**
 * 주민등록번호 앞6(YYMMDD)+뒤1 로 생년월일·성별을 구한다.
 * 뒤1: 9·0 → 1800년대, 1·2·5·6 → 1900년대, 3·4·7·8 → 2000년대. 홀수 남, 짝수(0 포함) 여.
 * 형식이 틀리거나 없는 날짜면 null.
 */
export function deriveFromRrn(front6: string, back1: string): RrnDerived | null {
  if (!/^\d{6}$/.test(front6) || !/^\d$/.test(back1)) return null;
  const code = Number(back1);
  const century = code === 9 || code === 0 ? 1800 : [1, 2, 5, 6].includes(code) ? 1900 : 2000;
  const year = century + Number(front6.slice(0, 2));
  const birthDate = normalizeDate(`${year}-${front6.slice(2, 4)}-${front6.slice(4, 6)}`);
  if (!birthDate) return null;
  return { birthDate, gender: code % 2 === 1 ? 'M' : 'F', foreigner: code >= 5 && code <= 8 };
}
