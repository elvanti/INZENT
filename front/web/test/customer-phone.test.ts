import { describe, expect, it } from 'vitest';
import { formatPhoneInput } from '../src/features/customers/model/phone';

describe('휴대폰 번호 자동 하이픈', () => {
  it.each([
    ['01012345678', '010-1234-5678'],
    ['010-1234-5678', '010-1234-5678'],
    ['0101234', '010-1234'],
    ['010', '010'],
    ['0311234567', '031-123-4567'],
    ['0212345678', '02-1234-5678'],
    ['021234567', '02-123-4567'],
    ['010123456789', '010-1234-5678'],
    ['', ''],
  ])('%s → %s', (raw, want) => expect(formatPhoneInput(raw)).toBe(want));
});
