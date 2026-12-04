import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, OB, PA, SEED_M2, TA, TB } from './fixtures-m2';

// 0048 조직 팩스 설정: owner·admin 만 쓰고 바꾼 사람은 자기 자신, 구성원은 읽기, 다른 조직은 안 보임, bz_jobs 는 읽기만
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const owner = ctx(TA, OA, 'owner');
const admin = ctx(TA, AA, 'admin');
const planner = ctx(TA, PA, 'planner');
const sealed = new Uint8Array(40).fill(7);
const put = (c: typeof owner, by = c.userId, corp = '1234567890') =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`insert into app.tenant_fax_setting (tenant_id, link_id, secret_sealed, corp_num, sender_number, updated_by_user_id)
      values (${c.tenantId}, 'INZENT_TEST', ${sealed}::bytea, ${corp}, '0212345678', ${by})
      on conflict (tenant_id) do update set link_id = excluded.link_id, updated_by_user_id = excluded.updated_by_user_id`),
  );
const read = (c: typeof owner, role: 'bz_app' | 'bz_jobs' = 'bz_app') =>
  inTenant(t.db, c, async (tx) => (await tx.execute<{ link_id: string }>(sql`select link_id from app.tenant_fax_setting`)).rows, role);

describe('조직 팩스 설정(0048)', () => {
  it('planner 는 쓸 수 없고, 남의 이름으로 바꾼 사람을 남길 수 없다(42501), 형식이 틀리면 23514', async () => {
    await expectPgError(put(planner), '42501');
    await expectPgError(put(owner, PA), '42501');
    await expectPgError(put(owner, OA, '123'), '23514');
  });

  it('owner·admin 은 쓰고 지운다, 구성원은 읽는다, 다른 조직은 안 보인다, bz_jobs 는 읽기만', async () => {
    await put(owner);
    await put(admin); // 바꾸기(on conflict update)
    expect(await read(planner)).toEqual([{ link_id: 'INZENT_TEST' }]);
    expect(await read(ctx(TB, OB, 'owner'))).toEqual([]);
    expect(await read(ctx(TA, OA, 'owner'), 'bz_jobs')).toHaveLength(1);
    await expectPgError(
      inTenant(t.db, owner, (tx) => tx.execute(sql`update app.tenant_fax_setting set link_id = 'X'`), 'bz_jobs'),
      '42501',
    );
    // planner 의 삭제는 정책에 걸려 0행
    const del = await inTenant(t.db, planner, (tx) => tx.execute(sql`delete from app.tenant_fax_setting`));
    expect(del.affectedRows ?? 0).toBe(0);
    await inTenant(t.db, admin, (tx) => tx.execute(sql`delete from app.tenant_fax_setting`));
    expect(await read(owner)).toEqual([]);
  });

  it('감사 동작 코드 fax_setting', async () => {
    const r = await t.pg.query<{ code: string }>(`select code from audit.action_code where code = 'fax_setting'`);
    expect(r.rows).toHaveLength(1);
  });
});
