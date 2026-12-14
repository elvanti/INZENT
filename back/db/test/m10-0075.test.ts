import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, PA, SA, SEED_M2, TA, TB, OB } from './fixtures-m2';
import { CA1, CAO, CB1, SEED_M3 } from './fixtures-m3';
import { invariantViolations } from './invariants';

// 0075: 상담 기록·실적 계약. 가시성·쓰기는 고객과 같고, 이은 고객의 담당 설계사가 같아야 한다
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
const admin = ctx(TA, AA, 'admin');
const owner = ctx(TA, OA, 'owner');
const other = ctx(TB, OB, 'owner');
type C = typeof planner;

const addConsult = (c: C, v: { planner?: string; customer?: string | null; tenant?: string } = {}) =>
  inTenant(t.db, c, async (tx) => {
    const r = await tx.execute<{ id: string }>(sql`
      insert into app.consultation (tenant_id, planner_user_id, customer_id, customer_name, phone, stage, at, created_by_user_id)
      values (${v.tenant ?? TA}, ${v.planner ?? PA}, ${v.customer ?? null}, '김가망', '01012345678', 'first_meeting',
              '2026-12-20T14:30', ${c.userId}) returning id`);
    return r.rows[0]!.id;
  });
const addContract = (c: C, v: { status?: string; contractDate?: string | null; expected?: string | null; customer?: string | null } = {}) =>
  inTenant(t.db, c, async (tx) => {
    const r = await tx.execute<{ id: string }>(sql`
      insert into app.sales_contract (tenant_id, planner_user_id, customer_id, status, monthly_premium, expected_date, contract_date,
                                      paid_installments, created_by_user_id)
      values (${TA}, ${PA}, ${v.customer ?? null}, ${v.status ?? 'in_force'}, 50000, ${v.expected ?? null}::date,
              ${v.contractDate === undefined ? '2026-01-10' : v.contractDate}::date, 3, ${c.userId}) returning id`);
    return r.rows[0]!.id;
  });

describe('0075 상담 기록', () => {
  it('본인·배정 assistant 가 쓰고, owner·admin 은 읽기만, 다른 조직은 못 본다', SLOW, async () => {
    const id = await addConsult(planner, { customer: CA1 });
    await addConsult(assistant);
    await expectPgError(addConsult(admin), '42501');
    await expectPgError(addConsult(owner), '42501');
    const seen = (c: C) =>
      inTenant(t.db, c, async (tx) => (await tx.execute(sql`select id from app.consultation where deleted_at is null`)).rows.length);
    expect(await seen(planner)).toBe(2);
    expect(await seen(admin)).toBe(2);
    expect(await seen(other)).toBe(0);
    const done = (c: C) =>
      inTenant(t.db, c, async (tx) =>
        (await tx.execute<{ version: number }>(sql`update app.consultation set status = 'done' where id = ${id} returning version`)).rows,
      );
    expect(await done(admin)).toEqual([]);
    expect(await done(planner)).toEqual([{ version: 2 }]);
  });

  it('남의 고객(담당이 다른 고객)·다른 조직 고객은 이을 수 없다', SLOW, async () => {
    await expectPgError(addConsult(planner, { customer: CAO }), '42501');
    await expectPgError(addConsult(planner, { customer: CB1 }), '42501');
  });

  it('행 DELETE 권한은 없다(지우기는 deleted_at)', SLOW, async () => {
    const id = await addConsult(planner);
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`delete from app.consultation where id = ${id}`)), '42501');
  });
});

describe('0075 실적 계약', () => {
  it('성립 상태는 계약일, 예정·무산은 예정일이 있어야 한다', SLOW, async () => {
    await expectPgError(addContract(planner, { contractDate: null }), '23514');
    await expectPgError(addContract(planner, { status: 'planned', contractDate: null }), '23514');
    await addContract(planner, { status: 'planned', contractDate: null, expected: '2026-12-30' });
    await addContract(assistant, { customer: CA1 });
  });

  it('owner·admin 은 쓰지 못하고, 남의 고객은 이을 수 없다', SLOW, async () => {
    await expectPgError(addContract(owner), '42501');
    await expectPgError(addContract(admin), '42501');
    await expectPgError(addContract(planner, { customer: CAO }), '42501');
  });

  it('보안 불변식 위반 없음(RLS FORCE·소유자·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
