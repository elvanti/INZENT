// 내부 도구 CSS Modules 가 쓰는 CSS 변수는 tokens.css·global.css 나 같은 파일에 정의된 것이어야 한다.
// 토큰 이름을 바꾸고 옛 참조가 남으면 브라우저는 조용히 무시하므로 테스트로 막는다(웹은 front/web/test/css-token-refs.test.ts)
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const read = (url: URL) => readFileSync(fileURLToPath(url), 'utf8');
const defined = (css: string) => new Set([...css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]!));
const known = new Set([
  ...defined(read(new URL('../../design-tokens/tokens.css', import.meta.url))),
  ...defined(read(new URL('../src/app/global.css', import.meta.url))),
]);
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => f.endsWith('.module.css'))
  .map((f) => ({ f, css: readFileSync(SRC + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));

describe('front/admin CSS Modules 토큰 참조', () => {
  it('파일이 있다', () => expect(files.length).toBeGreaterThan(0));
  it('없는 변수는 걸러진다', () => expect(known.has('--space-4')).toBe(false));
  it.each(files)('$f: 정의된 변수만 쓴다', ({ css }) => {
    const local = defined(css);
    for (const m of css.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) expect(known.has(m[1]!) || local.has(m[1]!), m[1]).toBe(true);
  });
});
