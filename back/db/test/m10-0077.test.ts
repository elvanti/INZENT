import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { SEED_M3 } from './fixtures-m3';
import { invariantViolations } from './invariants';

// 0077: 설계사 월 목표. 보기는 실적 계약과 같고, 쓰기는 본인만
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
const other = ctx(TB, OB, 'owner');
type C = typeof planner;

const set = (c: C, user: string, month = '2026-12-01', premium: number | null = 1_000_000, tenant: string = TA) =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`insert into app.performance_target (tenant_id, planner_user_id, month, premium)
                   values (${tenant}, ${user}, ${month}::date, ${premium})
                   on conflict (tenant_id, planner_user_id, month) do update set premium = excluded.premium, updated_at = now()`),
  );
const seen = (c: C) =>
  inTenant(t.db, c, async (tx) => (await tx.execute<{ p: number }>(sql`select premium::int as p from app.performance_target`)).rows.map((r) => r.p));

describe('0077 월 목표', () => {
  it('본인이 정하고 바꾸며, 대표·배정 보조는 보고, 다른 조직은 못 본다', SLOW, async () => {
    await set(planner, PA);
    await set(planner, PA, '2026-12-01', 2_000_000);
    expect(await seen(planner)).toEqual([2_000_000]);
    expect(await seen(owner)).toEqual([2_000_000]);
    expect(await seen(assistant)).toEqual([2_000_000]);
    expect(await seen(other)).toEqual([]);
  });

  it('남의 목표와 보조의 목표는 쓰지 못한다', SLOW, async () => {
    await expectPgError(set(owner, PA), '42501');
    await expectPgError(set(assistant, PA), '42501');
    await expectPgError(set(assistant, SA), '42501');
    await expectPgError(set(other, OB, '2026-12-01', 1, TA), '42501');
  });

  it('달은 1일로만, 금액은 1원 이상', SLOW, async () => {
    await expectPgError(set(planner, PA, '2026-12-02'), '23514');
    await expectPgError(set(planner, PA, '2027-01-01', 0), '23514');
  });

  it('보안 불변식 위반 없음(RLS FORCE·소유자·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
