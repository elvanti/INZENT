import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadMigrations, migrate, MigrationError } from '../src/migrate';

const T = { timeout: 60_000 };
let pg: PGlite;
beforeEach(async () => {
  pg = await PGlite.create();
}, 60_000);
afterEach(async () => {
  await pg.close();
});

function dirWith(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'bzmig-'));
  for (const [n, s] of Object.entries(files)) writeFileSync(join(d, n), s);
  return d;
}
const applied = async () =>
  (await pg.query<{ id: string; name: string }>('select id, name from public.schema_migrations order by id')).rows;
const tableExists = async (t: string) =>
  (await pg.query<{ r: string | null }>('select to_regclass($1)::text as r', [t])).rows[0]!.r !== null;

describe('loadMigrations', () => {
  it('번호순으로 읽고 id·name·체크섬을 만든다(.sql 외 파일 무시)', () => {
    const d = dirWith({ '0001_m1_b.sql': 'select 2;', '0000_m0_a.sql': 'select 1;', 'README.md': 'x' });
    const m = loadMigrations(d);
    expect(m.map((x) => [x.id, x.name])).toEqual([
      ['0000', 'm0_a'],
      ['0001', 'm1_b'],
    ]);
    expect(m[0]!.checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['번호 빠짐', { '0000_a.sql': '', '0002_c.sql': '' }],
    ['번호 중복', { '0000_a.sql': '', '0000_b.sql': '' }],
    ['0000으로 시작 안 함', { '0001_a.sql': '' }],
    ['잘못된 이름', { '0000-A.sql': '' }],
    ['확장자 오타(조용히 건너뛰면 안 됨)', { '0000_a.sql': '', '0001_b.SQL': '' }],
    ['확장자 덧붙음', { '0000_a.sql': '', '0001_b.sql.txt': '' }],
  ])('%s → MigrationError', (_n, files) => {
    expect(() => loadMigrations(dirWith(files))).toThrow(MigrationError);
  });
});

it('CRLF·LF 줄바꿈은 체크섬이 같다(Windows 체크아웃)', () => {
  const lf = loadMigrations(dirWith({ '0000_a.sql': 'select 1;\nselect 2;\n' }))[0]!;
  const crlf = loadMigrations(dirWith({ '0000_a.sql': 'select 1;\r\nselect 2;\r\n' }))[0]!;
  expect(crlf.checksum).toBe(lf.checksum);
});

describe('migrate', () => {
  const base = { '0000_m0_a.sql': 'create table t1(x int);', '0001_m1_b.sql': 'create table t2(x int);' };

  it('순서대로 적용·기록하고, 다시 돌리면 적용 0건', T, async () => {
    const m = loadMigrations(dirWith(base));
    expect(await migrate(pg, m)).toEqual(['0000', '0001']);
    expect(await applied()).toEqual([
      { id: '0000', name: 'm0_a' },
      { id: '0001', name: 'm1_b' },
    ]);
    expect(await migrate(pg, m)).toEqual([]);
  });

  it('적용된 파일이 바뀌면 MigrationError, 새 파일도 적용하지 않는다', T, async () => {
    await migrate(pg, loadMigrations(dirWith(base)));
    const changed = loadMigrations(
      dirWith({ ...base, '0000_m0_a.sql': 'create table t1(x int, y int);', '0002_m2_c.sql': 'create table t3(x int);' }),
    );
    await expect(migrate(pg, changed)).rejects.toThrow(MigrationError);
    expect(await tableExists('t3')).toBe(false);
  });

  it('적용 기록에 있는데 파일이 없으면 MigrationError', T, async () => {
    await migrate(pg, loadMigrations(dirWith(base)));
    await expect(migrate(pg, loadMigrations(dirWith({ '0000_m0_a.sql': base['0000_m0_a.sql'] })))).rejects.toThrow(
      MigrationError,
    );
  });

  it('중간 파일이 실패하면 그 파일만 통째로 롤백, 앞 파일은 유지', T, async () => {
    const m = loadMigrations(
      dirWith({ '0000_m0_a.sql': 'create table t1(x int);', '0001_m1_b.sql': 'create table t2(x int); select 1/0;' }),
    );
    await expect(migrate(pg, m)).rejects.toThrow(MigrationError);
    expect(await applied()).toEqual([{ id: '0000', name: 'm0_a' }]);
    expect(await tableExists('t1')).toBe(true);
    expect(await tableExists('t2')).toBe(false);
  });
});
