// tokens.json 로더와 이름 규칙. build / check 스크립트가 공유한다.
import { readFileSync } from 'node:fs';

export const pkgUrl = (file) => new URL(`../${file}`, import.meta.url);
export const source = JSON.parse(readFileSync(pkgUrl('tokens.json'), 'utf8'));

export const MODES = ['light', 'dark'];

/** 리프 토큰을 { path, value, type } 으로 순회한다. $type 은 상위 그룹에서 상속. */
export function* walk(node, path = [], inheritedType) {
  const type = node.$type ?? inheritedType;
  if ('$value' in node) {
    yield { path, value: node.$value, type };
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    if (!key.startsWith('$')) yield* walk(child, [...path, key], type);
  }
}

const REF = /^\{([^}]+)\}$/;

/** '{color.primitive.blue.700}' -> ['color','primitive','blue','700'], 참조가 아니면 null */
export function refPath(value) {
  const m = typeof value === 'string' ? REF.exec(value) : null;
  return m ? m[1].split('.') : null;
}

/** 참조를 끝까지 따라가 원시 값을 돌려준다. 순환이면 경로를 담아 throw. */
export function resolve(value, seen = []) {
  const path = refPath(value);
  if (!path) return value;
  const key = path.join('.');
  if (seen.includes(key)) throw new Error(`순환 참조: ${[...seen, key].join(' -> ')}`);
  const target = path.reduce((node, k) => node?.[k], source);
  if (!target || !('$value' in target)) throw new Error(`참조를 찾을 수 없음: ${value}`);
  return resolve(target.$value, [...seen, key]);
}

/**
 * 전체 경로 -> 변수 이름('--' 제외). Figma code syntax 와 같다(tokens.json $description).
 * DEFAULT 생략, color.primitive.* 는 'primitive' 를, color.semantic.{mode}.* 는 'semantic.{mode}' 를 떼고 'color' 는 남긴다.
 */
export function tokenName(path) {
  let segments = path;
  if (path[0] === 'color' && path[1] === 'primitive') segments = ['color', ...path.slice(2)];
  else if (path[0] === 'color' && path[1] === 'semantic') segments = ['color', ...path.slice(3)];
  return segments.filter((s) => s !== 'DEFAULT').join('-');
}

/**
 * elevation 값 검사: offsetY 는 부호 있는 px, blur 는 0 이상 px. 'ms' 같은 단위가 들어오면 CSS 그림자가 통째로 버려지므로 빌드에서 막는다.
 * 통과하면 값을 그대로 돌려준다.
 */
export function checkElevation(value, at = 'elevation') {
  for (const layer of ['core', 'cast']) {
    const { offsetY, blur } = value?.[layer] ?? {};
    if (!/^-?\d+(\.\d+)?px$/.test(offsetY ?? ''))
      throw new Error(`${at}.${layer}.offsetY 는 px 이어야 함: ${JSON.stringify(offsetY)}`);
    if (!/^\d+(\.\d+)?px$/.test(blur ?? ''))
      throw new Error(`${at}.${layer}.blur 는 0 이상 px 이어야 함: ${JSON.stringify(blur)}`);
  }
  return value;
}

/** 같은 이름이 두 번 생성되면 throw. items: [{ name, path }] */
export function assertUniqueNames(items) {
  const seen = new Map();
  for (const { name, path } of items) {
    const at = path.join('.');
    if (seen.has(name)) throw new Error(`변수 이름 중복: --${name} (${seen.get(name)}, ${at})`);
    seen.set(name, at);
  }
}

/** mode 의 의미 색 목록: [{ name('color-...'), path, ref(원시 토큰 경로), value(풀린 값) }] */
export function semanticColors(mode) {
  const base = ['color', 'semantic', mode];
  const list = [...walk(source.color.semantic[mode])].map(({ path, value }) => {
    const full = [...base, ...path];
    const ref = refPath(value);
    if (!ref || ref[0] !== 'color' || ref[1] !== 'primitive') {
      throw new Error(`의미 토큰은 color.primitive.* 만 참조할 수 있음: ${full.join('.')} = ${JSON.stringify(value)}`);
    }
    return { name: tokenName(full), path: full, ref, value: resolve(value) };
  });
  assertUniqueNames(list);
  return list;
}

// 참조는 의미 색(color.semantic.*)에서만 지원한다. 그 밖(원시 색·기본 토큰)의 참조는 직렬화되지 않으므로 로드 시점에 막는다.
const hasRef = (v) => refPath(v) !== null || (v !== null && typeof v === 'object' && Object.values(v).some(hasRef));
for (const { path, value } of walk({ ...source, color: { primitive: source.color.primitive } })) {
  if (hasRef(value)) throw new Error(`참조는 의미 색에서만 쓸 수 있음: ${path.join('.')} = ${JSON.stringify(value)}`);
}
