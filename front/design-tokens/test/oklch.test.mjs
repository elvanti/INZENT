import { describe, expect, it } from 'vitest';
import { blend, oklchToHex, parseThemes, resolveHex } from '../scripts/oklch.mjs';

describe('oklch 변환', () => {
  it('양 끝값과 Tailwind slate-900', () => {
    expect(oklchToHex(1, 0, 0)).toBe('#FFFFFF');
    expect(oklchToHex(0, 0, 0)).toBe('#000000');
    expect(oklchToHex(0.208, 0.042, 265.76)).toBe('#0F172B');
  });
  it('블록 파싱: 다크는 라이트를 상속하고 var() 를 푼다', () => {
    const css = ":root {\n  --a: oklch(1 0 0);\n  --b: var(--a);\n}\n[data-theme='dark'] {\n  --a: oklch(0 0 0);\n}\n";
    const t = parseThemes(css);
    expect(resolveHex(t.light, 'b')).toBe('#FFFFFF');
    expect(resolveHex(t.dark, 'b')).toBe('#000000');
  });
  it('blend', () => {
    expect(blend('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  });
});
