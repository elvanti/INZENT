import { describe, expect, it } from 'vitest';
import { calculateSimpleInterest, interestTax } from '../src/index.js';

describe('단리 계산', () => {
  it('예금: 1천만원 연 3.5% 12개월 → 이자 35만, 일반과세 53,900', () => {
    expect(
      calculateSimpleInterest({ kind: 'deposit', amount: 10_000_000, annualRate: 3.5, months: 12, tax: 'general' }),
    ).toEqual({ principal: 10_000_000, interest: 350_000, tax: 53_900, netInterest: 296_100, maturity: 10_296_100 });
  });
  it('적금: 월 10만원 연 4% 12개월 → 이자 = 10만×4%/12×78 = 26,000', () => {
    const r = calculateSimpleInterest({ kind: 'installment', amount: 100_000, annualRate: 4, months: 12, tax: 'exempt' });
    expect(r).toEqual({ principal: 1_200_000, interest: 26_000, tax: 0, netInterest: 26_000, maturity: 1_226_000 });
  });
  it('세금: 일반은 소득세 14%·지방세 10%를 각각 10원 미만 버림, 세금우대 9%+0.5%', () => {
    // 12,345 × 14% = 1,728.3 → 1,720, 지방세 172 → 170
    expect(interestTax(12_345, 'general')).toBe(1_890);
    // 12,345 × 9% = 1,111.05 → 1,110, × 0.5% = 61.7 → 60
    expect(interestTax(12_345, 'preferential')).toBe(1_170);
    expect(interestTax(12_345, 'exempt')).toBe(0);
  });
  it('소수 이율도 부동소수 오차 없이(2.15% × 1억 × 6개월 = 1,075,000)', () => {
    expect(
      calculateSimpleInterest({ kind: 'deposit', amount: 100_000_000, annualRate: 2.15, months: 6, tax: 'exempt' })
        ?.interest,
    ).toBe(1_075_000);
  });
  it('잘못된 입력은 null', () => {
    const ok = { kind: 'deposit', amount: 1_000, annualRate: 3, months: 12, tax: 'general' } as const;
    expect(calculateSimpleInterest({ ...ok, amount: 0 })).toBeNull();
    expect(calculateSimpleInterest({ ...ok, amount: 1.5 })).toBeNull();
    expect(calculateSimpleInterest({ ...ok, months: 0 })).toBeNull();
    expect(calculateSimpleInterest({ ...ok, annualRate: -1 })).toBeNull();
    expect(calculateSimpleInterest({ ...ok, annualRate: Number.NaN })).toBeNull();
  });
});
