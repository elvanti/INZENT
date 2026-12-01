import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { importSeed, isOldPath, SeedImportError } from '../src/tasks/seed-import';

// R12o 권고 R4: .old 표식 경로 필터를 실제 입력으로 검증한다(data/ 에는 .old 가 아직 없다).
// ARCHITECTURE.md §9: 디렉터리 `x.old/`, 파일 `v1.old.json` 은 참조 전용이라 시드가 아니다.
vi.setConfig({ testTimeout: 60_000 });

const OLD = [
  'claim-templates/x.old/v1.json', // .old 디렉터리
  'claim-templates/non_life/v1.old.json', // .old 파일
  'claim-templates/non_life.old/v1.json', // 업권 디렉터리 자체가 .old
  'claim-templates/x.old/sub/deeper/v1.json', // .old 아래 중첩
  'claim-templates/a/x.old/b/v1.json', // 중간 .old
  'x.old/claim-templates/non_life/v1.json', // 최상위 .old
  'insurers/ganada.old.json', // 다른 시드 종류의 .old 파일
  'claim-forms/non_life/ganada.old/v1.json',
  'v1.old', // 확장자 없는 .old 파일
  '.old/v1.json', // 이름이 .old 뿐인 디렉터리
];
const ACTIVE = [
  'claim-templates/gold/v1.json', // 'old' 가 이름 끝에 붙지 않음(gold)
  'claim-templates/old-name/v1.json', // 'old-' 접두
  'claim-templates/non_life/v1.json',
  'claim-templates/older/v1.json', // .older 와 닮은 이름
  'claim-templates/x.older/v1.json',
  'claim-templates/x-old/v1.json', // 하이픈 old
  'claim-templates/told/v1.json',
  'claim-templates/non_life/v1.json.bak', // 확장자가 .old 가 아님
  'insurers/old.json', // 점 없는 old
  'insurers/bold.json',
];

describe('isOldPath(실입력)', () => {
  it.each(OLD)('.old 표식 경로는 제외한다: %s', (p) => {
    expect(isOldPath(p)).toBe(true);
  });
  it.each(ACTIVE)('오탐 후보(정상 경로)는 제외하지 않는다: %s', (p) => {
    expect(isOldPath(p)).toBe(false);
  });
});

describe('importSeed 의 .old 필터(실입력)', () => {
  let pg: PGlite;
  beforeAll(async () => {
    pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
    await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  }, 120_000);
  afterAll(async () => {
    await pg?.close();
  });
  const rows = async () => (await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template`)).rows[0]!.n;

  // 내용이 검증을 통과할 수 없는 가짜 입력: 필터가 거르지 못하면 SeedImportError 로 드러난다
  const bad = (path: string) => ({ path, data: { not: 'a template' } });

  it('통제군: 정상 경로의 잘못된 JSON 은 검증 실패로 거부된다(필터가 과하게 거르지 않는다는 증거)', async () => {
    for (const p of ['claim-templates/gold/v1.json', 'claim-templates/old-name/v1.json'])
      await expect(importSeed(pg, [bad(p)])).rejects.toBeInstanceOf(SeedImportError);
    expect(await rows()).toBe(0);
  });

  it.each(OLD.filter((p) => p.endsWith('.json')))('.old 경로의 잘못된 JSON 은 검증에도 반영에도 들어가지 않는다: %s', async (p) => {
    const r = await importSeed(pg, [bad(p)]);
    expect(r).toMatchObject({ templates: { inserted: 0, updated: 0, unchanged: 0 }, insurers: 0, insurerLines: 0, layouts: { inserted: 0, updated: 0, unchanged: 0 } });
    expect(await rows()).toBe(0);
  });

  it('.old 입력 여러 개 + 정상 잘못된 JSON 1개가 섞이면 정상 경로 것만 오류에 나온다', async () => {
    const files = [...OLD.filter((p) => p.endsWith('.json')).map(bad), bad('claim-templates/gold/v1.json')];
    const err = await importSeed(pg, files).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SeedImportError);
    const msg = (err as Error).message;
    expect(msg).toContain('claim-templates/gold/v1.json');
    expect(msg).not.toMatch(/\.old/);
  });
});
