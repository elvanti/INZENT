import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';
import { TA, TB, UA1, UB1 } from '../src/fixtures';
import { withTenant, type TenantCtx } from '../src/with-tenant';
import { asAppNoCtx, assertUnprivileged, count, expectPgError } from './helpers';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

const adminA: TenantCtx = { tenantId: TA, userId: UA1, role: 'admin' };
const asAdminA = <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(t.db, adminA, async (tx) => (await assertUnprivileged(tx), fn(tx)), { dbRole: 'bz_app' });
const superCountB = async () =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from app.customer where tenant_id = '${TB}'`)).rows[0]!.n;
// 42501 = insufficient_privilege (RLS WITH CHECK 위반)
const RLS_VIOLATION = '42501';

describe('테넌트 A 컨텍스트에서 B 행', () => {
  it('SELECT: A 3행만 보이고 B는 0행', async () => {
    await asAdminA(async (tx) => {
      expect(await count(tx)).toBe(3);
      expect(await count(tx, sql`tenant_id = ${TB}`)).toBe(0);
    });
  });

  it('UPDATE·DELETE: 0행, B 데이터 그대로', async () => {
    await asAdminA(async (tx) => {
      const u = await tx.execute(sql`update app.customer set name = 'x' where tenant_id = ${TB}`);
      const d = await tx.execute(sql`delete from app.customer where tenant_id = ${TB}`);
      expect([u.affectedRows, d.affectedRows]).toEqual([0, 0]);
    });
    const b = await t.pg.query<{ name: string }>(`select name from app.customer where tenant_id = '${TB}'`);
    expect(b.rows).toEqual([{ name: 'B-고객1' }]);
  });

  it('B로 INSERT → RLS 오류', async () => {
    await expectPgError(
      asAdminA((tx) => tx.execute(sql`insert into app.customer (tenant_id, owner_user_id, name) values (${TB}, ${UB1}, 'evil')`)),
      RLS_VIOLATION,
    );
    expect(await superCountB()).toBe(1);
  });

  it('A 행을 B로 옮기는 UPDATE → RLS 오류(조용한 0행 아님)', async () => {
    await expectPgError(asAdminA((tx) => tx.execute(sql`update app.customer set tenant_id = ${TB}`)), RLS_VIOLATION);
    expect(await superCountB()).toBe(1);
  });
});

describe('컨텍스트 미설정(래퍼 없이 bz_app)', () => {
  it('SELECT는 조용히 0행', async () => {
    await asAppNoCtx(t.db, async (tx) => {
      await assertUnprivileged(tx);
      expect(await count(tx)).toBe(0);
    });
  });

  it('INSERT는 RLS 오류', async () => {
    await expectPgError(
      asAppNoCtx(t.db, (tx) => tx.execute(sql`insert into app.customer (tenant_id, owner_user_id, name) values (${TA}, ${UA1}, 'x')`)),
      RLS_VIOLATION,
    );
  });
});

it('대조: 슈퍼유저 연결은 FORCE RLS도 우회해 4행을 본다(그래서 테스트마다 역할을 확인한다)', async () => {
  const r = await t.pg.query<{ n: number }>(`select count(*)::int n from app.customer`);
  expect(r.rows[0]!.n).toBe(4);
});
