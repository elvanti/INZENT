// C2 드리프트 검사: back/api/openapi.json 의 operation 과 docs/api/*.md 가 어긋나면 실패한다.
// 단독 실행: npx vitest run tooling/docs-api-check
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  docEnvKeys,
  docErrorCodes,
  extractConfigEnvKeys,
  extractHttpErrors,
  openapiOperations,
  parseDoc,
} from './parse.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const spec = openapiOperations(JSON.parse(readFileSync(root('back/api/openapi.json'), 'utf8')));

/** @type {Map<string,string>} */ const docHeads = new Map();
/** @type {Map<string,string>} */ const docRows = new Map();
const dups = [];
for (const f of readdirSync(root('docs/api')).filter((n) => n.endsWith('.md') && n !== 'README.md')) {
  const d = parseDoc(readFileSync(root(`docs/api/${f}`), 'utf8'));
  for (const [k, v] of d.headings) docHeads.set(k, v);
  for (const [k, v] of d.rows) docRows.set(k, v);
  dups.push(...d.dup.map((k) => `${f}: ${k}`));
}

const diff = (a, b) => [...a.keys()].filter((k) => !b.has(k)).sort();
const fmt = (missingInDocs, missingInSpec) =>
  `문서에 없음: [${missingInDocs.join(', ')}]\nopenapi에 없음: [${missingInSpec.join(', ')}]`;

describe('docs/api 드리프트', () => {
  it('openapi operationId 집합 == 문서 헤딩 operationId 집합', () => {
    expect(spec.size).toBe(107);
    const a = diff(spec, docHeads);
    const b = diff(docHeads, spec);
    expect(a.length + b.length, fmt(a, b)).toBe(0);
    expect(dups, `중복 헤딩: ${dups.join(', ')}`).toEqual([]);
  });

  it('openapi operationId 집합 == 문서 상단 표 operationId 집합', () => {
    const a = diff(spec, docRows);
    const b = diff(docRows, spec);
    expect(a.length + b.length, fmt(a, b)).toBe(0);
  });

  it.each([
    ['헤딩', docHeads],
    ['상단 표', docRows],
  ])('operation 의 method+path 가 문서(%s)와 일치한다', (_n, doc) => {
    const bad = [...spec]
      .filter(([id, mp]) => doc.has(id) && doc.get(id) !== mp)
      .map(([id, mp]) => `${id}: openapi=${mp} / 문서=${doc.get(id)}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});

// ---- 2차: 오류 코드 · 환경변수 ----
const read = (p) => readFileSync(root(p), 'utf8');
const srcFiles = (dir) =>
  readdirSync(root(dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? srcFiles(`${dir}/${e.name}`)
      : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')
        ? [`${dir}/${e.name}`]
        : [],
  );

// errors.ts 의 고정 코드: 검증 실패(400)·없는 경로(404). 기본값 bad_request 는 err.code 가 없는 4xx 용 폴백(문서 §4에 별도 서술).
const FIXED_4XX = [
  ['validation_failed', 400],
  ['not_found', 404],
  // customers/routes.ts 는 이 코드만 HttpError 가 아니라 reply.status(409).send 로 직접 낸다(duplicateIds 동반).
  ['duplicate_candidates', 409],
];
// 정적으로 추출되지 않는 동적 코드는 명시적 허용 목록으로 다룬다(이유 주석 필수). 문서에 없어도 되는 것이 아니라,
// "코드 쪽 집합에 이 목록을 더해" 문서와 대조한다.
// - customer-records/routes.ts: `new HttpError(err === 'missing_customer' ? 404 : 400, \`relation_${err}\`, ...)`.
//   err 는 packages/shared RelationError 유니온이므로 거기서 값을 읽어 `relation_<err>` 로 전개한다(상태: missing_customer 404, 나머지 400).
const DYNAMIC_SOURCES = [{ file: 'back/api/src/modules/customer-records/routes.ts', marker: '`relation_${err}`' }];
// 규칙: 5xx 코드(문서에는 노출 코드 internal_error 만 허용)(template_broken, storage_unavailable 등)는 errors.ts 가 응답에서 internal_error 로 가리므로 비교에서 제외한다.
// 4xx 만 (코드, 상태) 쌍으로 비교한다.

const thrown = srcFiles('back/api/src').flatMap((f) => extractHttpErrors(read(f)));
for (const d of DYNAMIC_SOURCES)
  expect(read(d.file), `동적 코드 생성부가 사라졌거나 바뀜: ${d.marker}`).toContain(d.marker);
const relationErrors = /type RelationError =([^;]+);/
  .exec(read('packages/shared/src/customers/relations.ts'))[1]
  .match(/'([a-z_]+)'/g)
  .map((q) => q.slice(1, -1));
thrown.push(...relationErrors.map((e) => ({ status: e === 'missing_customer' ? 404 : 400, code: `relation_${e}` })));

/** @type {Map<string,Set<number>>} 코드 -> 상태 집합 */
const code4xx = new Map();
const code5xx = new Set();
for (const { status, code } of [...FIXED_4XX.map(([code, status]) => ({ status, code })), ...thrown]) {
  if (status >= 500) code5xx.add(code);
  else code4xx.set(code, (code4xx.get(code) ?? new Set()).add(status));
}
const docCodes = new Map();
const doc5xx = [];
for (const { status, code } of docErrorCodes(read('docs/api/README.md'))) {
  if (status >= 500) doc5xx.push(code);
  else docCodes.set(code, status);
}

describe('docs/api 오류 코드·환경변수 드리프트', () => {
  it('4xx 오류 코드 집합 == README 오류 코드 표 집합(5xx 제외)', () => {
    expect(code4xx.size).toBeGreaterThan(40);
    expect(relationErrors.length).toBe(5);
    const a = diff(code4xx, docCodes);
    const b = diff(docCodes, code4xx);
    expect(a.length + b.length, fmt(a, b)).toBe(0);
  });

  it('4xx 오류 코드의 HTTP 상태가 표와 일치한다', () => {
    const bad = [...code4xx]
      .filter(([c, s]) => docCodes.has(c) && (s.size !== 1 || !s.has(docCodes.get(c))))
      .map(([c, s]) => `${c}: 코드=${[...s].join('/')} / 문서=${docCodes.get(c)}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('5xx 는 internal_error 하나만 문서에 있고, 코드의 5xx 코드는 표에 없다', () => {
    expect(doc5xx).toEqual(['internal_error']);
    const leaked = [...code5xx].filter((c) => docCodes.has(c));
    expect(leaked, `5xx 코드가 오류 표에 있음: ${leaked.join(', ')}`).toEqual([]);
  });

  it('config.ts 환경변수 키 집합 == environment.md 키 집합', () => {
    const code = extractConfigEnvKeys(read('back/api/src/config.ts'));
    const doc = docEnvKeys(read('docs/api/environment.md'));
    expect(code.size).toBeGreaterThan(20);
    const a = diff(code, doc);
    const b = diff(doc, code);
    expect(a.length + b.length, fmt(a, b)).toBe(0);
  });
});
