import { describe, expect, it } from 'vitest';
import { isMfaFresh, MFA_CLOCK_SKEW_SEC, MFA_FRESH_SEC } from '../src/plugins/tenant';

describe('MFA 신선도(D-024 5분)', () => {
  const now = 1_800_000_000_000;
  const s = now / 1000;
  it('5분 안이면 신선, 지나면 아님, 없으면 아님', () => {
    expect(isMfaFresh(s - MFA_FRESH_SEC, now)).toBe(true);
    expect(isMfaFresh(s - MFA_FRESH_SEC - 1, now)).toBe(false);
    expect(isMfaFresh(null, now)).toBe(false);
  });
  it('시계 차이 한도를 넘는 미래 mfa_at은 신선하지 않다(신선도 무한 연장 방지)', () => {
    expect(isMfaFresh(s + MFA_CLOCK_SKEW_SEC, now)).toBe(true);
    expect(isMfaFresh(s + MFA_CLOCK_SKEW_SEC + 1, now)).toBe(false);
    expect(isMfaFresh(s + 86_400, now)).toBe(false);
  });
});
