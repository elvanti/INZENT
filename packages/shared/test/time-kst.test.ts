import { describe, expect, it } from 'vitest';
import { kstDate, parseKstTime, requireKstTime } from '../src/time/kst.js';

describe('parseKstTime', () => {
  it('오프셋 없으면 한국 시간, Z·+09:00 표기와 같은 순간', () => {
    const a = parseKstTime('2026-11-18T09:00');
    expect(a).toBe(parseKstTime('2026-11-18T00:00Z'));
    expect(a).toBe(parseKstTime('2026-11-18T09:00:00+09:00'));
    expect(parseKstTime('2026-11-18')).toBe(parseKstTime('2026-11-17T15:00Z'));
  });
  it('형식·범위 오류와 문자열이 아닌 값은 NaN', () => {
    for (const v of ['2026-02-30', '2026-13-01', '2026-11-18T24:00', 'x', '', null, undefined, 123]) {
      expect(parseKstTime(v)).toBeNaN();
    }
  });
  it('requireKstTime은 오류면 RangeError, kstDate는 한국 날짜', () => {
    expect(() => requireKstTime('x')).toThrow(RangeError);
    expect(kstDate(parseKstTime('2026-11-18T23:30'))).toBe('2026-11-18');
    expect(kstDate(parseKstTime('2026-11-18T15:30Z'))).toBe('2026-11-19');
  });
});
