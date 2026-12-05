import { afterEach, describe, expect, it } from 'vitest';
import { assertUniqueNames, refPath, resolve, semanticColors, source, tokenName } from '../scripts/tokens.mjs';

describe('tokenName', () => {
  it.each([
    [['color', 'primitive', 'blue', '700'], 'blue-700'],
    [['color', 'primitive', 'white'], 'white'],
    [['color', 'semantic', 'light', 'primary', 'DEFAULT'], 'color-primary'],
    [['color', 'semantic', 'dark', 'on-primary', 'subtle'], 'color-on-primary-subtle'],
    [['color', 'semantic', 'light', 'focus-ring'], 'color-focus-ring'],
    [['space', '4'], 'space-4'],
    [['font', 'family', 'sans'], 'font-family-sans'],
    [['font', 'caption'], 'font-caption'],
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
    expect(resolve('{color.primitive.blue.700}')).toBe('#1D4ED8');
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
    const primary = semanticColors('light').find((c) => c.name === 'color-primary');
    expect(primary).toMatchObject({ ref: ['color', 'primitive', 'jade', '700'], value: '#0E7C66' });
  });

  it('라이트와 다크의 토큰 이름 집합이 같다', () => {
    const names = (mode) => semanticColors(mode).map((c) => c.name);
    expect(names('dark')).toEqual(names('light'));
  });
});

describe('assertUniqueNames', () => {
  it('같은 이름이 두 번 나오면 throw', () => {
    const items = [
      { name: 'color-primary', path: ['a'] },
      { name: 'color-primary', path: ['b'] },
    ];
    expect(() => assertUniqueNames(items)).toThrow('변수 이름 중복: --color-primary (a, b)');
  });
});
