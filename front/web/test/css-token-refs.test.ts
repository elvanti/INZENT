// 웹 CSS Modules 가 쓰는 CSS 변수는 tokens.css·global.css 나 같은 파일에 정의된 것이어야 한다.
// UI v2(src/uiv2/)는 자기 토큰(uiv2/tokens.css)만 쓴다. v1 토큰을 섞으면 v2 빌드에서 값이 비어 조용히 깨진다.
// 토큰 이름을 바꾸고 옛 참조(--space-4 등)가 남으면 브라우저는 조용히 무시하므로 테스트로 막는다
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const read = (url: URL) => readFileSync(fileURLToPath(url), 'utf8');
const defined = (css: string) => new Set([...css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]!));
const knownV1 = new Set([
  ...defined(read(new URL('../../design-tokens/tokens.css', import.meta.url))),
  ...defined(read(new URL('../src/app/global.css', import.meta.url))),
]);
const knownV2 = defined(read(new URL('../src/uiv2/tokens.css', import.meta.url)));
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => f.endsWith('.module.css'))
  .map((f) => ({ f, css: readFileSync(SRC + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));

describe('front/web CSS Modules 토큰 참조', () => {
  it('파일이 있다', () => expect(files.length).toBeGreaterThan(0));
  it('없는 변수는 걸러진다', () => expect(knownV1.has('--space-4')).toBe(false));
  it('v2 는 v1 토큰을 모른다', () => expect(knownV2.has('--padding-24')).toBe(false));
  it.each(files)('$f: 정의된 변수만 쓴다', ({ f, css }) => {
    const known = f.startsWith('uiv2/') ? knownV2 : knownV1;
    const local = defined(css);
    for (const m of css.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) expect(known.has(m[1]!) || local.has(m[1]!), m[1]).toBe(true);
  });
});
