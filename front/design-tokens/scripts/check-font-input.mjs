// 입력 글꼴(typography.body.md)은 터치(pointer: coarse) 환경에서 16px 미만이면 iOS 가 입력 시 화면을 확대한다.
// 데스크톱(mouse) 입력은 14px 조밀형이 허용된다(DESIGN_SPEC_v2 §1-6, Master 승인 9-3).
// 검사: (1) typography.body.md.size >= 16px. (2) CSS 에서 입력류 선택자의 16px 미만 font-size 는 `@media (pointer: coarse)` 밖에서만 허용.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { source } from './tokens.mjs';

const MIN_PX = 16;
// 입력류는 합성 토큰 body.md.regular(--typography-body-md-regular)를 쓴다. 크기 토큰만 보면 합성 쪽이 줄어도 놓친다
const body = source.typography?.body?.md;
for (const [at, fontSize] of [
  ['typography.body.md.size', body?.size?.$value],
  ['typography.body.md.regular.fontSize', body?.regular?.$value?.fontSize],
]) {
  const px = /^\d+(\.\d+)?px$/.test(fontSize ?? '') ? Number.parseFloat(fontSize) : Number.NaN;
  if (!(px >= MIN_PX)) {
    console.error(`${at}(입력 글꼴)는 ${MIN_PX}px 이상이어야 함: ${JSON.stringify(fontSize)}`);
    process.exit(1);
  }
  console.log(`${at} ${fontSize} >= ${MIN_PX}px (입력 글꼴)  OK`);
}

// coarse 미디어쿼리 블록 안의 입력류 font-size 선언이 16px 미만이면 위반.
// URL.pathname 은 Windows 에서 '/C:/...' 라 join 하면 'C:\C:\...' 가 된다 — fileURLToPath 로 OS 경로를 얻는다
const root = fileURLToPath(new URL('../../', import.meta.url));
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.css')) files.push(p);
  }
})(join(root, 'web/src'));
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.css')) files.push(p);
  }
})(join(root, 'ui/src'));

const bad = [];
const toPx = (v, unit) => (unit === 'rem' ? Number(v) * 16 : Number(v));
// '.875rem' 처럼 앞 0 이 없는 값도 읽는다(못 읽으면 기준 미달을 놓친다)
const SIZE = /font-size:\s*(\d*\.?\d+)(px|rem)/;
for (const f of files) {
  const css = readFileSync(f, 'utf8');
  for (const m of css.matchAll(/@media[^{]*pointer:\s*coarse[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)) {
    for (const r of m[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const size = r[2].match(SIZE);
      if (/input|select|textarea|field|control/i.test(r[1]) && size && toPx(size[1], size[2]) < MIN_PX)
        bad.push(`${f}: ${r[1].trim()} ${size[0]}`);
    }
  }
}
if (bad.length) {
  console.error(`coarse 포인터 입력 글자는 ${MIN_PX}px 이상이어야 함:\n${bad.map((b) => `- ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`coarse 미디어쿼리 입력 font-size 검사 ${files.length}개 CSS  OK`);

// Tailwind 입력 컴포넌트: 폭 기반 md:text-sm 금지, coarse 에서 text-base(16px) 필수.
const UI = join(root, 'ui/src/shadcn');
const tw = [];
for (const name of ['input', 'textarea', 'select']) {
  const src = readFileSync(join(UI, `${name}.tsx`), 'utf8');
  if (/\bmd:text-/.test(src)) tw.push(`${name}.tsx: 폭 기반 md:text-* 사용(coarse 기준이어야 함)`);
  if (!src.includes('[@media(pointer:coarse)]:text-base'))
    tw.push(`${name}.tsx: [@media(pointer:coarse)]:text-base 없음`);
}
if (tw.length) {
  console.error(`입력 컴포넌트 글자 규칙 위반:\n${tw.map((b) => `- ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('input·textarea·select: coarse 에서 text-base, md:text-* 없음  OK');
