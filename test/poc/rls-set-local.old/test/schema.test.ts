import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

describe('schema fixture', () => {
  it('bz_app 역할은 슈퍼유저도 BYPASSRLS도 아니다', async () => {
    const r = await t.pg.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `select rolsuper, rolbypassrls from pg_roles where rolname = 'bz_app'`,
    );
    expect(r.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it('테넌트 테이블은 ENABLE + FORCE RLS', async () => {
    const r = await t.pg.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'app' and c.relkind = 'r' order by c.relname`,
    );
    expect(r.rows).toEqual([
      { relname: 'assistant_assignment', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'customer', relrowsecurity: true, relforcerowsecurity: true },
    ]);
  });

  it('시드: 슈퍼유저(RLS 우회)로 보면 고객 4행(A 3, B 1)', async () => {
    const r = await t.pg.query<{ tenant_id: string; n: number }>(
      `select tenant_id, count(*)::int n from app.customer group by tenant_id order by tenant_id`,
    );
    expect(r.rows.map((x) => x.n)).toEqual([3, 1]);
  });
});
