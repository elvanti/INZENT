// tokens.json -> tokens.css (CSS 변수) + tokens.ts (값이 풀린 TS 상수)
import { writeFileSync } from 'node:fs';
import {
  MODES,
  assertUniqueNames,
  checkElevation,
  pkgUrl,
  semanticColors,
  source,
  tokenName,
  walk,
} from './tokens.mjs';

const HEADER = '생성 파일: tokens.json 에서 `pnpm tokens:build` 로 생성. 직접 수정 금지.';

const { color, ...baseGroups } = source;
const named = (tokens, prefix = []) =>
  tokens.map((t) => ({ ...t, path: [...prefix, ...t.path], name: tokenName([...prefix, ...t.path]) }));

const primitives = named([...walk(color.primitive)], ['color', 'primitive']);
const baseTokens = named([...walk(baseGroups)]);
for (const t of baseTokens) if (t.type === 'elevation') checkElevation(t.value, t.path.join('.'));
const semantic = Object.fromEntries(MODES.map((mode) => [mode, semanticColors(mode)]));

// 한 요소에 함께 선언되는 변수(:root 의 원시·기본 + 각 테마의 의미 토큰)끼리 이름이 겹치면 안 된다.
for (const mode of MODES) assertUniqueNames([...primitives, ...baseTokens, ...semantic[mode]]);

// ---------- CSS ----------

const quoteFamily = (name) => (name.includes(' ') ? `'${name}'` : name);

function cssValue({ value, type }) {
  switch (type) {
    case 'dimension':
    case 'duration':
    case 'fontWeight':
    case 'number':
      return String(value);
    case 'fontFamily':
      return value.map(quoteFamily).join(', ');
    case 'typography':
      return `${value.fontWeight} ${value.fontSize}/${value.lineHeight} var(--font-family-base)`;
    case 'shadow':
      return [value.offsetX, value.offsetY, value.blur, value.spread === '0px' ? null : value.spread, value.color]
        .filter(Boolean)
        .join(' ');
    case 'cubicBezier':
      return `cubic-bezier(${value.join(', ')})`;
    case 'elevation':
      // Figma effect 스타일: 가장자리(core) + 드리운 그림자(cast) 두 겹. 색은 테마의 의미 색
      return `0 ${value.core.offsetY} ${value.core.blur} var(--color-effect-shadow-core), 0 ${value.cast.offsetY} ${value.cast.blur} var(--color-effect-shadow-cast)`;
    default:
      throw new Error(`지원하지 않는 $type: ${type}`);
  }
}

const block = (selector, lines) => `${selector} {\n${lines.map((l) => `  ${l}`).join('\n')}\n}\n`;

// 그림자는 테마 색(var)을 품는다. :root 에만 두면 다크 블록의 색으로 다시 풀리지 않으므로 테마 블록마다 선언한다
const isElevation = (t) => t.type === 'elevation';
const semanticBlock = (selector, mode) =>
  block(selector, [
    `color-scheme: ${mode};`,
    ...semantic[mode].map(({ name, ref }) => `--${name}: var(--${tokenName(ref)});`),
    ...baseTokens.filter(isElevation).map((t) => `--${t.name}: ${cssValue(t)};`),
  ]);

const css = [
  `/* ${HEADER} */\n`,
  '/* 원시 팔레트 + 기본 토큰. 컴포넌트 CSS 는 원시 색을 직접 쓰지 않는다. */',
  block(':root', [
    ...primitives.map(({ name, value }) => `--${name}: ${value};`),
    ...baseTokens.filter((t) => !isElevation(t)).map((t) => `--${t.name}: ${cssValue(t)};`),
  ]),
  '/* 의미 토큰. MVP 는 라이트 고정이며 prefers-color-scheme 자동 적용은 생성하지 않는다. */',
  semanticBlock(":root, [data-theme='light']", 'light'),
  semanticBlock("[data-theme='dark']", 'dark'),
].join('\n');

// ---------- TS ----------

const camel = (s) => s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

function unitless(value) {
  if (!/^-?\d+(\.\d+)?(px|ms)$/.test(value)) throw new Error(`px/ms 값이 아님: ${value}`);
  return Number.parseFloat(value);
}

function tsValue({ value, type }) {
  switch (type) {
    case 'dimension':
    case 'duration':
      return unitless(value);
    case 'fontWeight':
    case 'number':
    case 'fontFamily':
    case 'cubicBezier':
      return value;
    case 'typography':
      return {
        fontSize: unitless(value.fontSize),
        lineHeight: unitless(value.lineHeight),
        fontWeight: value.fontWeight,
      };
    case 'elevation':
      return {
        core: { offsetY: unitless(value.core.offsetY), blur: unitless(value.core.blur) },
        cast: { offsetY: unitless(value.cast.offsetY), blur: unitless(value.cast.blur) },
      };
    case 'shadow':
      return {
        offsetX: unitless(value.offsetX),
        offsetY: unitless(value.offsetY),
        blur: unitless(value.blur),
        spread: unitless(value.spread),
        color: value.color,
      };
    default:
      throw new Error(`지원하지 않는 $type: ${type}`);
  }
}

function nest(entries) {
  const out = {};
  for (const [path, value] of entries) {
    const keys = path.map(camel);
    const last = keys.pop();
    keys.reduce((node, key) => (node[key] ??= {}), out)[last] = value;
  }
  return out;
}

const tokens = {
  color: {
    primitive: nest(primitives.map((t) => [t.path.slice(2), t.value])),
    ...Object.fromEntries(
      MODES.map((mode) => [
        mode,
        // 키는 CSS 이름에서 'color-' 를 뗀 camelCase (--color-on-primary-subtle -> onPrimarySubtle)
        Object.fromEntries(semantic[mode].map(({ name, value }) => [camel(name.slice('color-'.length)), value])),
      ]),
    ),
  },
  ...nest(baseTokens.map((t) => [t.path, tsValue(t)])),
};

const ts = [
  `// ${HEADER}`,
  '// 참조가 풀린 값. px/ms 단위는 숫자로 변환(RN 재사용 가능).',
  `export const tokens = ${JSON.stringify(tokens, null, 2)} as const;`,
  '',
  'export type Tokens = typeof tokens;',
  `export type ThemeMode = ${MODES.map((m) => `'${m}'`).join(' | ')};`,
  '',
].join('\n');

writeFileSync(pkgUrl('tokens.css'), css);
writeFileSync(pkgUrl('tokens.ts'), ts);
console.log(
  `tokens.css, tokens.ts 생성: 원시 색 ${primitives.length}, 의미 색 ${MODES.map((m) => `${m} ${semantic[m].length}`).join(' / ')}, 기본 토큰 ${baseTokens.length}`,
);
