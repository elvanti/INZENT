import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { invariantViolations } from './invariants';

// 0071: 쿠폰 개인 구매. 서버 가격의 묶음만, 주문과 원장(purchase)이 함께 남는다. 결제는 토스 전까지 시험 통과(운영 거절은 API)
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const as = (user: string, role: string) => <T>(fn: Parameters<typeof inTenant<T>>[2]) =>
  inTenant<T>(t.db, ctx(TA, user, role as never), fn);
const buy = (user: string, role: string, bundle: string) =>
  as(user, role)(async (tx) =>
    (await tx.execute<{ order_id: string; balance: number }>(sql`select * from app.coupon_test_purchase(${bundle})`)).rows[0]!,
  );

describe('0071 쿠폰 개인 구매', () => {
  it('DB 불변 조건(RLS FORCE·소유자·PUBLIC 실행 없음)을 지킨다', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('묶음을 사면 서버 가격으로 주문이 남고 내 몫이 늘며, 원장은 purchase(주문)·감사가 남는다', SLOW, async () => {
    const a = await buy(PA, 'planner', 'c10');
    expect(a.balance).toBe(10);
    const b = await buy(PA, 'planner', 'c30');
    expect(b.balance).toBe(40);
    const orders = await as(PA, 'planner')(async (tx) =>
      (await tx.execute(sql`select bundle_id, quantity, amount_krw, status, payment from app.coupon_order order by created_at, quantity`)).rows,
    );
    expect(orders).toEqual([
      { bundle_id: 'c10', quantity: 10, amount_krw: 9900, status: 'paid', payment: 'test' },
      { bundle_id: 'c30', quantity: 30, amount_krw: 27000, status: 'paid', payment: 'test' },
    ]);
    const ledger = await t.pg.query<{ kind: string; delta: number; order_id: string }>(
      `select kind, delta, order_id from app.coupon_ledger where kind = 'purchase' order by id`,
    );
    expect(ledger.rows).toEqual([
      { kind: 'purchase', delta: 10, order_id: a.order_id },
      { kind: 'purchase', delta: 30, order_id: b.order_id },
    ]);
    const audit = await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log where action = 'coupon_purchase'`);
    expect(audit.rows[0]!.n).toBe(2);
  });

  it('남의 주문은 안 보이고(대표도), 앱은 주문·몫에 직접 쓰지 못한다', SLOW, async () => {
    const seen = await as(OA, 'owner')(async (tx) => (await tx.execute(sql`select id from app.coupon_order`)).rows);
    expect(seen).toEqual([]);
    await expectPgError(
      asRole(t.db, 'bz_app', (tx) =>
        tx.execute(sql`insert into app.coupon_order (tenant_id, user_id, bundle_id, quantity, amount_krw, status, payment)
                       values (${TA}, ${PA}, 'c10', 10, 0, 'paid', 'test')`),
      ),
      '42501',
    );
  });

  it('없는·꺼진 묶음은 IZC03, 보조자는 IZC02', SLOW, async () => {
    await expectPgError(buy(PA, 'planner', 'nope'), 'IZC03');
    await t.pg.query(`update ref.coupon_bundle set active = false where id = 'c100'`);
    await expectPgError(buy(PA, 'planner', 'c100'), 'IZC03');
    await t.pg.query(`update ref.coupon_bundle set active = true where id = 'c100'`);
    await expectPgError(buy(SA, 'assistant', 'c10'), 'IZC02');
  });

  it('원장 purchase 는 주문 없이 쓸 수 없고, 한 주문은 한 번만 넣는다', SLOW, async () => {
    const w = (await t.pg.query<{ id: string }>(`select id from app.coupon_wallet where user_id = $1`, [PA])).rows[0]!.id;
    await expectPgError(
      t.pg.query(`insert into app.coupon_ledger (tenant_id, wallet_id, delta, kind, actor_user_id) values ($1, $2, 5, 'purchase', $3)`, [TA, w, PA]),
      '23514',
    );
    const o = (await t.pg.query<{ id: string }>(`select id from app.coupon_order limit 1`)).rows[0]!.id;
    await expectPgError(
      t.pg.query(
        `insert into app.coupon_ledger (tenant_id, wallet_id, delta, kind, actor_user_id, order_id) values ($1, $2, 5, 'purchase', $3, $4)`,
        [TA, w, PA, o],
      ),
      '23505',
    );
  });
});
