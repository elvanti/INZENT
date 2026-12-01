import { describe, expect, it } from 'vitest';
import { contrast, luminance } from '../scripts/contrast.mjs';

describe('WCAG 대비 계산', () => {
  it('휘도의 양 끝값', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#FFFFFF')).toBeCloseTo(1, 10);
  });

  it.each([
    ['#000000', '#FFFFFF', 21],
    ['#FFFFFF', '#FFFFFF', 1],
    ['#767676', '#FFFFFF', 4.54], // 흰 배경에서 AA(4.5)를 넘는 가장 밝은 회색으로 알려진 값
    ['#777777', '#FFFFFF', 4.48],
    ['#64748B', '#FFFFFF', 4.76], // slate-500 / white (DESIGN_SPEC §2-5)
    ['#64748B', '#F1F5F9', 4.34], // slate-500 / slate-100, 스펙의 금지쌍
  ])('%s / %s = %d', (fg, bg, expected) => {
    expect(contrast(fg, bg)).toBeCloseTo(expected, 2);
  });

  it('전경과 배경을 바꿔도 같다', () => {
    expect(contrast('#1D4ED8', '#FFFFFF')).toBe(contrast('#FFFFFF', '#1D4ED8'));
  });

  it('#RRGGBB 가 아니면 throw', () => {
    expect(() => luminance('rgba(11, 18, 32, 0.5)')).toThrow('#RRGGBB 형식이 아님');
    expect(() => luminance('#FFF')).toThrow('#RRGGBB 형식이 아님');
  });
});
