import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { invariantViolations } from './invariants';

// 0070: 쿠폰 테스트 충전. 결제 전까지 개발·스테이징에서 설계사가 자기 몫을 직접 채운다(운영 거절은 API 몫)
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  // 0072: 테스트 충전은 개발자만. AA 는 개발자가 아니다
  await t.pg.query(`update app.app_user set developer = true where id in ($1, $2, $3)`, [PA, OB, SA]);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const charge = (tenant: string, user: string, role: string, qty: number) =>
  inTenant(t.db, ctx(tenant, user, role as never), async (tx) =>
    (await tx.execute<{ b: number }>(sql`select app.coupon_test_charge(${qty}) b`)).rows[0]!.b,
  );

describe('0070 쿠폰 테스트 충전', () => {
  it('DB 불변 조건(RLS FORCE·소유자·PUBLIC 실행 없음)을 지킨다', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('구성원이 자기 몫을 채우고, 원장은 test_charge(충전한 사람)·감사가 남는다', SLOW, async () => {
    expect(await charge(TA, PA, 'planner', 100)).toBe(100);
    expect(await charge(TA, PA, 'planner', 5)).toBe(105);
    expect(await charge(TB, OB, 'owner', 1)).toBe(1);
    const l = await t.pg.query<{ kind: string; delta: number; actor: string; op: string | null }>(
      `select kind, delta, actor_user_id actor, operator_id op from app.coupon_ledger where tenant_id = $1 order by id`,
      [TA],
    );
    expect(l.rows).toEqual([
      { kind: 'test_charge', delta: 100, actor: PA, op: null },
      { kind: 'test_charge', delta: 5, actor: PA, op: null },
    ]);
    const a = await t.pg.query<{ n: number }>(
      `select count(*)::int n from audit.audit_log where action = 'coupon_test_charge' and tenant_id = $1`,
      [TA],
    );
    expect(a.rows[0]!.n).toBe(2);
  });

  it('개발자가 아니면(0072) 못 채운다', SLOW, async () => {
    await expectPgError(charge(TA, AA, 'admin', 1), '42501');
  });

  it('보조자는 못 채우고, 수량은 1..1000', SLOW, async () => {
    await expectPgError(charge(TA, SA, 'assistant', 1), 'IZC02');
    await expectPgError(charge(TA, PA, 'planner', 0), 'P0001');
    await expectPgError(charge(TA, PA, 'planner', 1001), 'P0001');
  });

  it('원장에 test_charge 를 거꾸로(음수·충전한 사람 없이) 쓸 수 없다', SLOW, async () => {
    const w = (await t.pg.query<{ id: string }>(`select id from app.coupon_wallet where tenant_id = $1 and user_id = $2`, [TA, PA])).rows[0]!.id;
    await expectPgError(
      t.pg.query(`insert into app.coupon_ledger (tenant_id, wallet_id, delta, kind) values ($1, $2, 3, 'test_charge')`, [TA, w]),
      '23514',
    );
  });
});
