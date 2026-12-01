// 규칙 공용: import 지정자를 저장소 루트 기준 경로로 푼다(상대 지정자만. 패키지 이름은 null).
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';

const toPosix = (p) => p.split(sep).join('/');

/** 현재 파일의 루트 기준 경로(예: 'back/api/src/server.ts'). 루트 밖이면 null. */
export function fileOf(context) {
  const file = context.filename;
  const rel = toPosix(relative(context.cwd, isAbsolute(file) ? file : join(context.cwd, file)));
  return rel.startsWith('..') ? null : rel;
}

/** 상대 지정자를 루트 기준 경로로 풀고 확장자(.js·.ts·.tsx·.mjs)를 뗀다. 패키지 지정자면 null. */
export function targetOf(file, specifier) {
  if (typeof specifier !== 'string' || !/^\.\.?(\/|$)/.test(specifier)) return null;
  const p = toPosix(normalize(join(dirname(file), specifier)));
  return p.replace(/\.(m?[jt]sx?)$/, '');
}

/** ImportDeclaration·ExportNamed/All·동적 import(문자열)의 지정자 노드마다 cb(node, value) */
export function onImports(cb) {
  const src = (node) => {
    if (node.source && typeof node.source.value === 'string') cb(node.source, node.source.value);
  };
  return {
    ImportDeclaration: src,
    ExportNamedDeclaration: src,
    ExportAllDeclaration: src,
    ImportExpression: src,
  };
}
