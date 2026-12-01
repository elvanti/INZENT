import { describe, expect, it } from 'vitest';
import { analyzeRrn, rrnChecksumOk } from '../src/customers/rrn.js';

describe('analyzeRrn', () => {
  it('세기·성별 파생', () => {
    expect(analyzeRrn('900101', '1234568').derived).toMatchObject({ birthDate: '1990-01-01', gender: 'M' });
    expect(analyzeRrn('050101', '4234567').derived).toMatchObject({ birthDate: '2005-01-01', gender: 'F' });
    expect(analyzeRrn('050101', '9234567').derived?.birthDate).toBe('1805-01-01');
  });
  it('없는 날짜·미완성은 derived null', () => {
    expect(analyzeRrn('901301', '1234567').derived).toBeNull();
    expect(analyzeRrn('900101', '123').complete).toBe(false);
  });
  it('체크섬', () => {
    expect(rrnChecksumOk('900101', '1234568')).toBe(true);
    expect(rrnChecksumOk('900101', '1234567')).toBe(false);
    expect(rrnChecksumOk('900101', '12')).toBeNull();
  });
});
