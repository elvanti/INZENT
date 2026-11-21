// R15: ERD 생성기 검사. 결정성, 카탈로그와의 일치(테이블·FK), 묶음 합집합.
// 단독 실행: npx vitest run tooling/erd
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { build, GROUPS_FILE, readCatalog } from './generate.mjs';

/** @type {Awaited<ReturnType<typeof build>>} */
let a;
/** @type {Awaited<ReturnType<typeof readCatalog>>} */
let cat;
beforeAll(async () => {
  a = await build();
  cat = await readCatalog();
}, 120_000);

const tableIds = () => cat.tables.map((t) => `${t.schema}.${t.name}`);
/** mermaid 파일에서 엔티티 블록 이름(속성이 있는 상자)만 뽑아 '<스키마>.<테이블>'로 */
const entitiesOf = (mmd) =>
  [...mmd.matchAll(/^ {2}([a-z]+)_(\w+?)(?:__dormant)? \{$/gm)].map(([, s, t]) => `${s}.${t}`);

describe('ERD 생성(tooling/erd)', () => {
  it('결정적이다: 두 번 생성해도 모든 파일이 같다', async () => {
    const b = await build();
    expect([...b.files.keys()]).toEqual([...a.files.keys()]);
    for (const [f, s] of a.files) expect(b.files.get(f), f).toBe(s);
  }, 120_000);

  it('카탈로그의 모든 테이블이 schema.dbml에 있다', () => {
    const dbml = a.files.get('schema.dbml');
    const inDbml = [...dbml.matchAll(/^Table (\S+) \{$/gm)].map((m) => m[1]);
    expect(inDbml).toEqual(tableIds());
    expect(a.stats.tables).toBe(cat.tables.length);
  });

  it('FK 개수가 카탈로그(pg_constraint contype=f)와 같다', () => {
    const dbml = a.files.get('schema.dbml');
    const fks = cat.constraints.filter((k) => k.type === 'f').length;
    expect(fks).toBeGreaterThan(0);
    expect((dbml.match(/^Ref /gm) ?? []).length).toBe(fks);
    expect(a.stats.fks).toBe(fks);
  });

  it('묶음 파일의 테이블 합집합 = 전체 − 미할당, 묶음끼리 겹치지 않는다', () => {
    const groups = JSON.parse(readFileSync(GROUPS_FILE, 'utf8')).groups;
    const seen = groups.flatMap((g) => entitiesOf(a.files.get(`${g.id}.mmd`)));
    expect(new Set(seen).size).toBe(seen.length);
    const expected = tableIds().filter((id) => !a.stats.unassigned.includes(id));
    expect([...seen].sort()).toEqual([...expected].sort());
    if (a.stats.unassigned.length)
      expect(entitiesOf(a.files.get('_unassigned.mmd')).sort()).toEqual([...a.stats.unassigned].sort());
  });

  it('mermaid 간이 구문 검사: erDiagram 머리, 블록 짝, 관계 줄 형식', () => {
    const rel = /^ {2}\w+ (\|\||\|o)--(o\{|o\|) \w+ : "[^"]+"$/;
    const attr = /^ {4}[A-Za-z][A-Za-z0-9_]* [A-Za-z_][A-Za-z0-9_]*( (PK|FK|UK)(, (PK|FK|UK))*)?( "[^"]*")?$/;
    for (const [f, s] of a.files) {
      if (!f.endsWith('.mmd')) continue;
      const lines = s
        .trimEnd()
        .split('\n')
        .filter((l) => !/^\s*%%/.test(l));
      expect(lines[0], f).toBe('erDiagram');
      let open = false;
      for (const l of lines.slice(1)) {
        if (open) {
          if (l === '  }') open = false;
          else expect(l, `${f}: 속성 줄`).toMatch(attr);
        } else if (/^ {2}\w+ \{$/.test(l)) open = true;
        else expect(l, `${f}: 관계 줄`).toMatch(rel);
      }
      expect(open, `${f}: 닫히지 않은 블록`).toBe(false);
    }
  });
});
