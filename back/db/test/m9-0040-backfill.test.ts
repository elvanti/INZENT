import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';
import { AA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';

// 0040 ①의 기존 배정 정리는 운영처럼 슈퍼유저가 아닌 소유자 역할(bz_owner)로 돌 때도 active assistant 의 배정을 남겨야 한다.
// (membership 이 FORCE RLS 인 채로 돌면 소유자에게 구성원이 0행으로 보여 모든 배정이 회수됐다 — PR #12 리뷰.
//  다른 DB 테스트는 슈퍼유저로 마이그레이션해 RLS 를 건너뛰므로 이 경로를 못 본다)
let t: TestDb;
const all = loadMigrations(MIGRATIONS_DIR);
const m0040 = all.find((m) => m.id === '0040')!;

beforeAll(async () => {
  t = await emptyDb();
  await migrate(t.pg, all.filter((m) => m.id < '0040'));
  await t.pg.exec(SEED_M2);
  // admin 이 보조자로 남아 있는 배정(역할이 바뀌었는데 회수되지 않은 경우)
  await t.pg.query(`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values ($1, $2, $3)`, [TA, AA, PA]);
  await t.pg.exec(`begin; set local role bz_owner; ${m0040.sql}; commit;`);
}, 120_000);
afterAll(async () => {
  await t.pg.close();
});

describe('0040 기존 배정 정리(소유자 역할, RLS 적용)', () => {
  it('active assistant 의 배정은 남기고, assistant 가 아닌 사람의 배정만 회수한다', SLOW, async () => {
    const rows = (
      await t.pg.query<{ t: string; a: string; revoked: boolean }>(
        `select tenant_id t, assistant_user_id a, revoked_at is not null revoked from app.assistant_assignment order by tenant_id, assistant_user_id`,
      )
    ).rows;
    const of = (tenant: string, assistant: string) => rows.find((r) => r.t === tenant && r.a === assistant)?.revoked;
    expect(of(TA, SA)).toBe(false);
    expect(of(TA, AA)).toBe(true);
    expect(of(TB, OB)).toBe(true);
  });

  it('정리 뒤 두 테이블의 FORCE RLS 가 되돌아와 있다', SLOW, async () => {
    const r = await t.pg.query<{ relname: string; f: boolean }>(
      `select relname, relforcerowsecurity f from pg_class where relname in ('assistant_assignment', 'membership') order by relname`,
    );
    expect(r.rows.map((x) => [x.relname, x.f])).toEqual([
      ['assistant_assignment', true],
      ['membership', true],
    ]);
  });
});
