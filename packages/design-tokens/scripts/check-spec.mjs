// 생성된 tokens.css 의 변수 이름·값을 design/DESIGN_SPEC.md 코드블록(§2-3, §2-4, §3)과 대조한다.
// 불일치가 있으면 목록을 출력하고 exit 1. 어느 쪽이 틀렸는지는 판단하지 않는다.
import { readFileSync } from 'node:fs';
import { pkgUrl } from './tokens.mjs';

/** 선언을 { 이름: [값, ...] } 으로 모은다. 같은 이름이 테마별로 여러 번 나오면 순서대로 쌓인다. */
function declarations(cssText) {
  const map = new Map();
  for (const [, name, value] of cssText.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    map.set(name, [...(map.get(name) ?? []), value.trim()]);
  }
  return map;
}

// §4 이후의 컴포넌트 예시(button.module.css)는 선언이 아니라 사용 예라 제외한다.
const specDoc = readFileSync(pkgUrl('../../design/DESIGN_SPEC.md'), 'utf8').split(/^## 4\./m)[0];
const spec = declarations([...specDoc.matchAll(/```css\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n'));
const built = declarations(readFileSync(pkgUrl('tokens.css'), 'utf8'));

const diffs = [];
for (const [name, values] of spec) {
  if (!built.has(name)) diffs.push(`스펙에만 있음: ${name}`);
  else if (values.join(' | ') !== built.get(name).join(' | ')) {
    diffs.push(`값 다름: ${name}\n    스펙   ${values.join(' | ')}\n    생성물 ${built.get(name).join(' | ')}`);
  }
}
for (const name of built.keys()) if (!spec.has(name)) diffs.push(`생성물에만 있음: ${name}`);

console.log(`스펙 변수 ${spec.size}개, 생성 변수 ${built.size}개, 불일치 ${diffs.length}건`);
if (diffs.length) {
  console.error(diffs.map((d) => `- ${d}`).join('\n'));
  process.exit(1);
}
