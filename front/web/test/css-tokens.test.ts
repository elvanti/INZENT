// 웹·내부 도구 CSS Modules 가 쓰는 var(--…)가 토큰(또는 같은 파일·실행 중 정의)에 있는지. 옛 토큰 이름이 남으면 실패한다.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const read = (p: string) => readFileSync(p, 'utf8');
const defined = (css: string) => new Set([...css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]!));
const TOKENS = defined(read(root('front/design-tokens/tokens.css')));
const GLOBAL = defined(read(root('front/web/src/app/global.css')));
// 실행 중에 라이브러리나 컴포넌트가 넣는 변수
const RUNTIME = /^--(radix-|xy-|gap$|sidebar-width)/;

const files = ['front/web/src', 'front/admin/src'].flatMap((dir) =>
  (readdirSync(root(dir), { recursive: true }) as string[])
    .map((f) => f.split('\\').join('/'))
    .filter((f) => f.endsWith('.module.css'))
    .map((f) => ({ f: `${dir}/${f}`, css: read(root(`${dir}/${f}`)).replace(/\/\*[\s\S]*?\*\//g, '') })),
);

describe('웹 CSS 토큰 참조', () => {
  it('파일이 있다', () => expect(files.length).toBeGreaterThan(20));
  it.each(files)('$f: 정의된 변수만', ({ css }) => {
    const local = defined(css);
    for (const m of css.matchAll(/var\((--[a-zA-Z0-9-]+)/g)) {
      const n = m[1]!;
      expect(TOKENS.has(n) || GLOBAL.has(n) || local.has(n) || RUNTIME.test(n), n).toBe(true);
    }
  });
  it('옛 이름은 정의돼 있지 않다', () => {
    expect(TOKENS.has('--space-4')).toBe(false);
    expect(GLOBAL.has('--space-4')).toBe(false);
  });
});
