// C2 드리프트 검사: back/api/openapi.json 의 operation 과 docs/api/*.md 가 어긋나면 실패한다.
// 단독 실행: npx vitest run tooling/docs-api-check
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openapiOperations, parseDoc } from './parse.mjs';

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
    expect(spec.size).toBe(77);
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
