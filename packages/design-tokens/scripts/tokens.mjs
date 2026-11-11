// tokens.json 로더와 이름 규칙. build.mjs / check-contrast.mjs 가 공유한다.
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

/** 참조를 끝까지 따라가 원시 값을 돌려준다. */
export function resolve(value) {
  const path = refPath(value);
  if (!path) return value;
  const target = path.reduce((node, key) => node?.[key], source);
  if (!target || !('$value' in target)) throw new Error(`참조를 찾을 수 없음: ${value}`);
  return resolve(target.$value);
}

// DESIGN_SPEC §2-4 의 이름이 "경로-kebab" 규칙과 다른 두 토큰. 스펙 이름을 따른다.
const SEMANTIC_NAME_OVERRIDES = {
  'primary.on-primary': 'on-primary',
  'primary.on-subtle': 'on-primary-subtle',
};

/** color.semantic.<mode> 아래 경로 -> 의미 토큰 이름(접두사 없음). 예: ['text','muted'] -> 'text-muted' */
export function semanticName(path) {
  return SEMANTIC_NAME_OVERRIDES[path.join('.')] ?? path.filter((s) => s !== 'DEFAULT').join('-');
}

/** 색 외 그룹의 경로 -> 변수 이름. motion.* 은 그룹명을, font.style.* 은 'style' 을 뺀다(DESIGN_SPEC §3). */
export function baseName(path) {
  if (path[0] === 'motion') return path.slice(1).join('-');
  if (path[0] === 'font' && path[1] === 'style') return ['font', ...path.slice(2)].join('-');
  return path.join('-');
}

/** mode 의 의미 색 목록: [{ name, ref(원시 토큰 경로 또는 null), value(풀린 값) }] */
export function semanticColors(mode) {
  return [...walk(source.color.semantic[mode])].map(({ path, value }) => ({
    name: semanticName(path),
    ref: refPath(value),
    value: resolve(value),
  }));
}
