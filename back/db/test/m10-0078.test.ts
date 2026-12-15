import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CA1, SEED_M3 } from './fixtures-m3';
import { invariantViolations } from './invariants';

// 0078: 증권 = 실적. 신규 계약(new)은 계약일·월 보험료가 있어야 하고, 유지 상태(keep_status)는 고객 쓰기 권한으로 바꾼다
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const owner = ctx(TA, OA, 'owner');
type C = typeof planner;

const add = (c: C, status: string, contractDate: string | null, premium: number | null) =>
  inTenant(t.db, c, async (tx) =>
    (
      await tx.execute<{ id: string; keep: string }>(sql`insert into app.policy (tenant_id, customer_id, product_name, contract_status, contract_date, premium_krw)
                     values (${TA}, ${CA1}, '보험', ${status}, ${contractDate}::date, ${premium}) returning id, keep_status as keep`)
    ).rows[0]!,
  );
const setKeep = (c: C, id: string, keep: string) =>
  inTenant(t.db, c, (tx) => tx.execute(sql`update app.policy set keep_status = ${keep} where id = ${id} returning id`));

describe('0078 신규 계약·유지 상태', () => {
  it('신규 계약은 계약일·월 보험료가 있어야 하고, 새 증권은 유지로 시작한다', SLOW, async () => {
    await expectPgError(add(planner, 'new', null, 1000), '23514');
    await expectPgError(add(planner, 'new', '2026-12-01', null), '23514');
    await expectPgError(add(planner, 'sold', '2026-12-01', 1000), '23514');
    expect(await add(planner, 'existing', null, null)).toMatchObject({ keep: 'in_force' });
    expect(await add(planner, 'new', '2026-12-01', 1000)).toMatchObject({ keep: 'in_force' });
  });

  it('유지 상태는 담당·배정 보조만 바꾸고, 대표는 못 바꾸며, 정한 값만 받는다', SLOW, async () => {
    const { id } = await add(planner, 'new', '2026-12-02', 2000);
    expect((await setKeep(planner, id, 'lapsed')).rows).toHaveLength(1);
    expect((await setKeep(assistant, id, 'terminated')).rows).toHaveLength(1);
    // owner 는 남의 고객 증권을 고칠 수 없다(RLS: 0행)
    expect((await setKeep(owner, id, 'in_force')).rows).toHaveLength(0);
    await expectPgError(setKeep(planner, id, 'paused'), '23514');
  });

  it('보안 불변식 위반 없음(RLS FORCE·소유자·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
