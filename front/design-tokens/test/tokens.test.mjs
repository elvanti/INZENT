import { afterEach, describe, expect, it } from 'vitest';
import { assertUniqueNames, checkElevation, refPath, resolve, semanticColors, source, tokenName } from '../scripts/tokens.mjs';

describe('tokenName', () => {
  it.each([
    [['color', 'primitive', 'blue', '700'], 'color-blue-700'],
    [['color', 'primitive', 'base', 'white'], 'color-base-white'],
    [['color', 'semantic', 'light', 'bg', 'primary'], 'color-bg-primary'],
    [['color', 'semantic', 'dark', 'text', 'interactive', 'on-primary'], 'color-text-interactive-on-primary'],
    [['color', 'semantic', 'light', 'border', 'focus', 'DEFAULT'], 'color-border-focus'],
    [['gap', '8'], 'gap-8'],
    [['font', 'family', 'base'], 'font-family-base'],
    [['typography', 'body', 'md', 'regular'], 'typography-body-md-regular'],
    [['focus', 'ring-offset'], 'focus-ring-offset'],
    [['z-index', 'dialog'], 'z-index-dialog'],
  ])('%j -> %s', (path, name) => {
    expect(tokenName(path)).toBe(name);
  });
});

describe('참조 해소', () => {
  const added = [];
  const addPrimitive = (key, value) => {
    source.color.primitive[key] = { $value: value };
    added.push(key);
  };
  afterEach(() => {
    for (const key of added.splice(0)) delete source.color.primitive[key];
  });

  it('참조 문자열을 경로로 나눈다', () => {
    expect(refPath('{color.primitive.blue.700}')).toEqual(['color', 'primitive', 'blue', '700']);
    expect(refPath('#1D4ED8')).toBeNull();
    expect(refPath(400)).toBeNull();
  });

  it('참조를 원시 값으로 푼다', () => {
    expect(resolve('{color.primitive.blue.700}')).toBe('#002FC1');
    expect(resolve('#123456')).toBe('#123456');
  });

  it('없는 참조는 throw', () => {
    expect(() => resolve('{color.primitive.blue.999}')).toThrow('참조를 찾을 수 없음');
  });

  it('순환 참조는 경로를 담아 throw', () => {
    addPrimitive('test-a', '{color.primitive.test-b}');
    addPrimitive('test-b', '{color.primitive.test-a}');
    expect(() => resolve('{color.primitive.test-a}')).toThrow(
      '순환 참조: color.primitive.test-a -> color.primitive.test-b -> color.primitive.test-a',
    );
  });
});

describe('semanticColors', () => {
  it('이름·참조·풀린 값을 돌려준다', () => {
    const primary = semanticColors('light').find((c) => c.name === 'color-bg-interactive-primary');
    expect(primary).toMatchObject({ ref: ['color', 'primitive', 'blue', '700'], value: '#002FC1' });
  });

  it('라이트와 다크의 토큰 이름 집합이 같다', () => {
    const names = (mode) => semanticColors(mode).map((c) => c.name);
    expect(names('dark')).toEqual(names('light'));
  });
});

describe('assertUniqueNames', () => {
  it('같은 이름이 두 번 나오면 throw', () => {
    const items = [
      { name: 'color-bg-primary', path: ['a'] },
      { name: 'color-bg-primary', path: ['b'] },
    ];
    expect(() => assertUniqueNames(items)).toThrow('변수 이름 중복: --color-bg-primary (a, b)');
  });
});

describe('checkElevation', () => {
  const ok = { core: { offsetY: '1px', blur: '2px' }, cast: { offsetY: '8px', blur: '16px' } };
  it('px 값은 통과', () => expect(checkElevation(ok)).toBe(ok));
  it('음수 offset 은 통과', () => expect(() => checkElevation({ ...ok, core: { offsetY: '-1px', blur: '2px' } })).not.toThrow());
  it('ms 같은 다른 단위는 거부', () =>
    expect(() => checkElevation({ ...ok, cast: { offsetY: '8ms', blur: '16px' } })).toThrow(/cast\.offsetY/));
  it('음수 blur 는 거부', () => expect(() => checkElevation({ ...ok, core: { offsetY: '1px', blur: '-2px' } })).toThrow(/core\.blur/));
});
