// 고객 입력 검증·정리. 오류는 필드별 한글 메시지로 모아 한 번에 돌려준다(화면·엑셀 검증 리포트 공용).
import { z } from 'zod';
import { CUSTOMER_TYPES } from '../codes.js';
import {
  deriveFromRrn,
  emptyToNull,
  isValidPhone,
  normalizeBirthDate,
  normalizeName,
  normalizePhone,
} from './normalize.js';
import { DRIVING_TYPES, GENDERS, type CustomerFieldError, type CustomerFields, type CustomerInput } from './types.js';

/** schema `memo CHECK (char_length(memo) <= 4000)`. */
export const MEMO_MAX_LENGTH = 4000;
/** 이름 길이 상한 [제안]. 문서에 없음. */
export const NAME_MAX_LENGTH = 50;

const optText = z.string().nullish();

/** 입력 모양(타입)만 본다. 형식 규칙은 validateCustomerInput 이 본다. */
export const customerInputSchema = z.object({
  customerType: z.enum(CUSTOMER_TYPES).optional(),
  name: z.string(),
  phone: optText,
  birthDate: optText,
  gender: z.enum(GENDERS).nullish(),
  rrnFront6: optText,
  rrnBack1: optText,
  jobCode: optText,
  jobText: optText,
  workplaceName: optText,
  homeAddress: optText,
  homeAddressDetail: optText,
  officeAddress: optText,
  officeAddressDetail: optText,
  isDriver: z.boolean().nullish(),
  drivingType: z.enum(DRIVING_TYPES).nullish(),
  memo: optText,
});

export type CustomerValidation = { ok: true; value: CustomerFields } | { ok: false; errors: CustomerFieldError[] };

/**
 * 입력을 정리하고 검증한다.
 * - 이름 필수, 전화·생년월일 형식, 주민번호 앞6 `^\d{6}$`·뒤1 `^\d$`(둘 중 하나만 있으면 오류), 메모 4000자.
 * - 주민번호로 구한 생년월일·성별이 입력값과 다르면 오류. 입력이 비어 있으면 주민번호 값으로 채운다.
 */
export function validateCustomerInput(input: unknown): CustomerValidation {
  const parsed = customerInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        field: (issue.path[0] ?? 'name') as keyof CustomerInput,
        message: '입력 값의 형식이 올바르지 않습니다.',
      })),
    };
  }
  const v = parsed.data;
  const errors: CustomerFieldError[] = [];
  const fail = (field: keyof CustomerInput, message: string) => errors.push({ field, message });

  const name = normalizeName(v.name);
  if (name === '') fail('name', '이름을 입력해 주세요.');
  else if (name.length > NAME_MAX_LENGTH) fail('name', `이름은 ${NAME_MAX_LENGTH}자 이하로 입력해 주세요.`);

  const phone = normalizePhone(v.phone);
  // 숫자가 하나도 없는 입력('abc')은 null 로 정규화돼 지우기로 읽혔다 — 비우지 않은 칸은 형식 오류로
  if (phone === null && typeof v.phone === 'string' && v.phone.trim() !== '')
    fail('phone', '전화번호 형식이 올바르지 않습니다.');
  else if (phone !== null && !isValidPhone(phone)) fail('phone', '전화번호 형식이 올바르지 않습니다.');

  const birthRaw = emptyToNull(v.birthDate);
  let birthDate = normalizeBirthDate(birthRaw);
  if (birthRaw !== null && birthDate === null) fail('birthDate', '생년월일이 올바른 날짜가 아닙니다.');

  let gender = v.gender ?? null;

  const rrnFront6 = emptyToNull(v.rrnFront6)?.replace(/\D/g, '') ?? null;
  const rrnBack1 = emptyToNull(v.rrnBack1);
  if (rrnFront6 !== null && !/^\d{6}$/.test(rrnFront6)) fail('rrnFront6', '주민등록번호 앞자리는 숫자 6자리입니다.');
  if (rrnBack1 !== null && !/^\d$/.test(rrnBack1)) fail('rrnBack1', '주민등록번호 뒷자리 첫 숫자는 한 자리입니다.');
  if ((rrnFront6 === null) !== (rrnBack1 === null)) {
    fail(rrnFront6 === null ? 'rrnFront6' : 'rrnBack1', '주민등록번호 앞자리와 뒷자리 첫 숫자를 함께 입력해 주세요.');
  }
  if (rrnFront6 !== null && rrnBack1 !== null && /^\d{6}$/.test(rrnFront6) && /^\d$/.test(rrnBack1)) {
    const derived = deriveFromRrn(rrnFront6, rrnBack1);
    if (!derived) {
      fail('rrnFront6', '주민등록번호 앞자리가 올바른 날짜가 아닙니다.');
    } else {
      if (birthDate !== null && birthDate !== derived.birthDate) {
        fail('birthDate', '생년월일이 주민등록번호와 다릅니다.');
      }
      if (gender !== null && gender !== derived.gender) fail('gender', '성별이 주민등록번호와 다릅니다.');
      birthDate ??= derived.birthDate;
      gender ??= derived.gender;
    }
  }

  const memo = v.memo == null || v.memo.trim() === '' ? null : v.memo;
  if (memo !== null && memo.length > MEMO_MAX_LENGTH) {
    fail('memo', `메모는 ${MEMO_MAX_LENGTH}자 이하로 입력해 주세요.`);
  }

  const jobCode = emptyToNull(v.jobCode);
  const jobText = emptyToNull(v.jobText);

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      customerType: v.customerType ?? 'managed',
      name,
      phone,
      birthDate,
      gender,
      rrnFront6,
      rrnBack1,
      jobCode,
      jobText,
      workplaceName: emptyToNull(v.workplaceName),
      homeAddress: emptyToNull(v.homeAddress),
      homeAddressDetail: emptyToNull(v.homeAddressDetail),
      officeAddress: emptyToNull(v.officeAddress),
      officeAddressDetail: emptyToNull(v.officeAddressDetail),
      // 운전 구분이 있으면 운전 여부는 그 값으로 정한다. 구분 없이 '안 함'만 오면 비운전으로 본다(영업용·자가용은 모름)
      isDriver: v.drivingType ? v.drivingType !== 'none' : (v.isDriver ?? null),
      drivingType: v.drivingType ?? (v.isDriver === false ? 'none' : null),
      memo,
    },
  };
}
