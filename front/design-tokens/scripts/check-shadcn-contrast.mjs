// DESIGN_SPEC_v2_shadcn §1-5: front/web/src/app/global.css 의 OKLCH 토큰(라이트·다크)을 읽어 WCAG AA 검사. 미달이면 exit 1.
import { readFileSync } from 'node:fs';
import { contrast } from './contrast.mjs';
import { blend, parseThemes, resolveHex } from './oklch.mjs';

const CSS = new URL('../../web/src/app/global.css', import.meta.url);
const themes = parseThemes(readFileSync(CSS, 'utf8'));
const T = 4.5; // 텍스트
const N = 3.0; // 비텍스트(UI 경계)

const SURFACES = ['background', 'card', 'muted', 'accent'];
const STATES = ['success', 'warning', 'danger', 'info'];
// [fg, bg, 기준, 모드(생략=둘 다), 비고]
const PAIRS = [
  ...['background', 'card', 'muted', 'popover', 'accent'].map((b) => ['foreground', b, T]),
  ...SURFACES.map((b) => ['muted-foreground', b, T]),
  ['primary-foreground', 'primary', T],
  ['primary-foreground', 'primary/90', T],
  ['accent-foreground', 'accent', T],
  ['sidebar-accent-foreground', 'sidebar-accent', T],
  ['secondary-foreground', 'secondary', T],
  ['destructive', 'card', T],
  ['destructive', 'muted', T],
  ['destructive-foreground', 'destructive', T],
  ...STATES.map((s) => [`${s}-subtle-foreground`, `${s}-subtle`, T]),
  ['primary-foreground', 'success', T, 'light'], // green solid 채움이 필요할 때만(라이트)
  ['sidebar-foreground', 'sidebar', T],
  ['sidebar-primary-foreground', 'sidebar-primary', T],
  ['hero-foreground', 'hero-from', T, 'light'],
  ['hero-foreground', 'hero-via', T, 'light'],
  ['primary', 'card', T],
  ['primary', 'background', T],
  ['input', 'card', N],
  ['input', 'background', N],
  ['input', 'muted', N, 'dark'],
  ['ring', 'background', N],
  ['ring', 'card', N],
  ['ring', 'primary', N, undefined, 'offset'], // 제약쌍(표시만, 설계안 1-5): offset 필수라 미달이어도 실패로 치지 않는다. 버튼 위 포커스링(offset 없이 맞닿을 때). 다크는 ring이 밝아 통과, 라이트는 같은 색이라 1.0
  ['destructive', 'card', N],
  ['sidebar-ring', 'sidebar', N],
];

const get = (decls, name) => {
  if (name.endsWith('/90')) return blend(resolveHex(decls, name.slice(0, -3)), resolveHex(decls, 'background'), 0.9);
  return resolveHex(decls, name);
};

const failures = [];
let count = 0;
for (const mode of ['light', 'dark']) {
  const decls = themes[mode];
  for (const [fg, bg, min, only, note] of PAIRS) {
    if (only && only !== mode) continue;
    const [fgHex, bgHex] = [get(decls, fg), get(decls, bg)];
    const ratio = contrast(fgHex, bgHex);
    const ok = ratio >= min;
    count += 1;
    console.log(
      `${mode.padEnd(5)} ${fg} / ${bg}`.padEnd(52) +
        ` ${fgHex} ${bgHex} ${ratio.toFixed(2).padStart(6)} >= ${min.toFixed(1)}  ${ok ? 'OK' : note ? '제약쌍(미달 확인, focus-ring-offset 필수)' : 'FAIL'}`,
    );
    if (!ok && !note) failures.push(`${mode} ${fg} / ${bg}: ${ratio.toFixed(2)} < ${min}`);
  }
}
console.log(`\nshadcn 토큰 ${count}쌍 검사, 기준 미달 ${failures.length}`);
if (failures.length) {
  console.error(`\n[기준 미달]\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}
