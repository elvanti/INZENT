// DESIGN_SPEC 5-4 공통 done_when (c)~(f): CSS 소스 규칙 검사.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const TOKENS = readFileSync(fileURLToPath(new URL('../../design-tokens/tokens.css', import.meta.url)), 'utf8');
// 하위 폴더(otp-input·qr-code·rrn-input 등)의 모듈도 본다
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => f.endsWith('.module.css'))
  .map((f) => ({ f, css: readFileSync(SRC + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));
// 원시 색(--color-{color.primitive 의 최상위 키}-*)은 tokens.json 에서 읽는다. 이름을 손으로 적으면 팔레트가 바뀔 때 원시 색이 의미 색으로 통과한다
const PRIMITIVES = Object.keys(
  (JSON.parse(readFileSync(fileURLToPath(new URL('../../design-tokens/tokens.json', import.meta.url)), 'utf8')) as {
    color: { primitive: Record<string, unknown> };
  }).color.primitive,
);
const RAW = new RegExp(`^--color-(${PRIMITIVES.join('|')})(-|$)`);
const semantic = new Set([...TOKENS.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!).filter((n) => !RAW.test(n)));

describe('front/ui CSS 규칙', () => {
  it('파일이 있다', () => expect(files.length).toBeGreaterThanOrEqual(10));
  it('원시 색은 의미 토큰 목록에 없다', () => {
    expect(PRIMITIVES.length).toBeGreaterThan(0);
    expect(semantic.has('--color-blue-700')).toBe(false);
    expect(semantic.has('--color-text-primary')).toBe(true);
  });
  it.each(files)('$f: 하드코딩 색·px 리터럴 없음', ({ css }) => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css).not.toMatch(/\b\d+(\.\d+)?px\b/);
  });
  it.each(files)('$f: 의미 토큰만, 존재하는 변수만', ({ css }) => {
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(semantic.has(m[1]!), m[1]).toBe(true);
  });
  it.each(files)('$f: :hover는 모두 @media (hover: hover) 안', ({ css }) => {
    const outside = css.replace(/@media \(hover: hover\)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    expect(outside).not.toContain(':hover');
  });
  it('입력류 font는 16px 이상(body-md, 시안 08 입력칸은 body-lg·거르기는 body-md-medium — iOS 확대 방지)', () => {
    const control = files.find((x) => x.f === 'styles/control.module.css')!.css;
    expect(control).toMatch(/\.control\s*\{[^}]*font:\s*var\(--typography-body-md-regular\)/);
    for (const { f, css } of files) for (const m of css.matchAll(/(?:input|textarea|select)[^{};]*\{[^}]*font:\s*([^;]+);/g)) expect(m[1], f).toMatch(/^var\(--typography-body-(?:md-(?:regular|medium)|lg-(?:regular|medium|semibold))\)$/);
  });
  it('transition·animation이 있는 파일은 reduced-motion을 끈다', () => {
    for (const { f, css } of files) if (/transition:|animation:/.test(css.replace(/@media \(prefers-reduced-motion[\s\S]*$/, ''))) expect(css, f).toMatch(/prefers-reduced-motion: reduce/);
  });
});
