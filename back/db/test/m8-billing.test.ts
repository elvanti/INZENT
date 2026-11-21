import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invoice, subscription, usageRecord } from './support/schema/app';
import { plan } from './support/schema/ref';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, PA, SEED_M2, TA, TB } from './fixtures-m2';
import { SEED_M8 } from './fixtures-m8';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M8);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const jobsA = ctx(TA, OA, 'owner'); // 배치는 테넌트를 순회하며 컨텍스트를 건다(역할 값은 정책에 쓰이지 않음)
const meter = (key: string, qty = 1, kind = 'fax_page', period = '2026-11-01', tenant = TA) =>
  inTenant(
    t.db,
    jobsA,
    (tx) =>
      tx.execute(sql`insert into app.usage_record (tenant_id, kind, qty, period, idempotency_key)
                     values (${tenant}, ${kind}::app.usage_kind, ${qty}, ${period}::date, ${key})`),
    'bz_jobs',
  );

describe('사용량 계량 (D-034)', () => {
  it('팩스 키는 fax:<행 테넌트>:<번호>만, 환불은 음수 fax-refund:<테넌트>:<번호>', SLOW, async () => {
    await meter(`fax:${TA}:R-10`, 2);
    await meter(`fax-refund:${TA}:R-10`, -2);
    await expectPgError(meter('fax:R-11', 1), '23514'); // 테넌트 없는 옛 형식
    await expectPgError(meter(`fax:${TB}:R-12`, 1), '23514'); // 다른 테넌트 키
    await expectPgError(meter(`fax:${TA}:  `, 1), '23514'); // 빈 번호
    await expectPgError(meter(`fax:${TA}:R-13`, -1), '23514'); // 전달 키에 음수
    await expectPgError(meter(`fax-refund:${TA}:R-13`, 1), '23514'); // 환불 키에 양수
    await expectPgError(meter(`fax:${TA}:R-14`, 1, 'sms'), '23514'); // 팩스 키인데 종류가 다름
  });

  it('멱등 키 유일, period는 그 달 1일, qty 0 불가', SLOW, async () => {
    await meter('msg:d-1', 1, 'sms');
    await expectPgError(meter('msg:d-1', 1, 'sms'), '23505');
    await expectPgError(meter('msg:d-2', 1, 'sms', '2026-11-18'), '23514');
    await expectPgError(meter('msg:d-3', 0, 'sms'), '23514');
  });

  it('append-only: 앱·배치는 고칠 권한이 없고, 슈퍼유저도 트리거가 막는다', SLOW, async () => {
    await expectPgError(inTenant(t.db, jobsA, (tx) => tx.execute(sql`update app.usage_record set qty = 9`), 'bz_jobs'), '42501');
    await expectPgError(t.pg.query(`update app.usage_record set qty = 9`), 'P0001');
    await expectPgError(t.pg.query(`delete from app.usage_record`), 'P0001');
  });

  it('앱(bz_app)은 계량을 쓸 수 없다(환불 위조 차단)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, ctx(TA, OA, 'owner'), (tx) =>
        tx.execute(sql`insert into app.usage_record (tenant_id, kind, qty, period, idempotency_key) values (${TA}, 'sms', -5, '2026-11-01', 'msg:x')`),
      ),
      '42501',
    );
  });

  it('shared 엔진(faxDeliveredUsage·faxRefundUsage)이 만드는 키 형식을 DB가 받는다', SLOW, async () => {
    // packages/shared usage/records.ts: fax:${tenantId}:${receiptNo} / fax-refund:${tenantId}:${receiptNo}
    await meter(`fax:${TA}:2026111800001`, 4);
    await meter(`fax-refund:${TA}:2026111800001`, -4);
  });
});

describe('열람 범위', () => {
  it('owner·admin만 구독·사용량·청구서를 본다(planner 0행)', SLOW, async () => {
    const seen = (c: ReturnType<typeof ctx>) =>
      inTenant(t.db, c, async (tx) => ({
        sub: (await tx.select().from(subscription)).length,
        use: (await tx.select().from(usageRecord)).length > 0,
        inv: (await tx.select().from(invoice)).length,
      }));
    expect(await seen(ctx(TA, AA, 'admin'))).toEqual({ sub: 1, use: true, inv: 1 });
    expect(await seen(ctx(TA, PA, 'planner'))).toEqual({ sub: 0, use: false, inv: 0 });
  });

  it('bz_app은 PG 빌링키 참조를 읽지 못한다', SLOW, async () => {
    await expectPgError(inTenant(t.db, ctx(TA, OA, 'owner'), (tx) => tx.execute(sql`select pg_billing_key_ref from app.subscription`)), '42501');
  });

  it('운영자는 테넌트 컨텍스트 없이 전체 구독·사용량·청구서를 본다', SLOW, async () => {
    const r = await asRole(t.db, 'bz_operator', async (tx) => ({
      sub: (await tx.execute<{ n: number }>(sql`select count(distinct tenant_id)::int n from app.subscription`)).rows[0]!.n,
      inv: (await tx.execute<{ n: number }>(sql`select count(distinct tenant_id)::int n from app.invoice`)).rows[0]!.n,
      plans: (await tx.select().from(plan)).length,
    }));
    expect(r).toEqual({ sub: 2, inv: 2, plans: 2 });
  });
});

describe('구독·청구서', () => {
  it('살아 있는 구독은 테넌트당 1개(운영자 관리)', SLOW, async () => {
    await expectPgError(
      asRole(t.db, 'bz_operator', (tx) =>
        tx.execute(sql`insert into app.subscription (tenant_id, plan_id, status, current_period_start, current_period_end)
                       values (${TA}, 'solo_monthly', 'active', '2026-11-01', '2026-12-01')`),
      ),
      '23505',
    );
    await expectPgError(
      inTenant(t.db, ctx(TA, OA, 'owner'), (tx) => tx.execute(sql`update app.subscription set status = 'canceled'`)),
      '42501',
    );
  });

  it('청구서: 배치가 draft로 만들고, 발행·결제는 막히며(D-034), 운영자는 void만', SLOW, async () => {
    const ins = (status?: string) =>
      inTenant(
        t.db,
        jobsA,
        (tx) =>
          status
            ? tx.execute(sql.raw(`insert into app.invoice (tenant_id, period, lines, subtotal_krw, vat_krw, total_krw, status)
                                  values ('${TA}', '2026-11-01', '[]', 100, 10, 110, '${status}')`))
            : tx.execute(sql`insert into app.invoice (tenant_id, period, lines, subtotal_krw, vat_krw, total_krw)
                             values (${TA}, '2026-11-01', '[]', 100, 10, 110)`),
        'bz_jobs',
      );
    await expectPgError(ins('issued'), '42501'); // status 열 INSERT 권한 없음
    await ins();
    await expectPgError(
      t.pg.query(`update app.invoice set status = 'issued' where tenant_id = $1 and period = '2026-11-01'`, [TA]),
      'P0001',
    );
    await expectPgError(
      inTenant(t.db, jobsA, (tx) => tx.execute(sql`update app.invoice set total_krw = 999 where period = '2026-11-01'`), 'bz_jobs'),
      '23514',
    );
    await expectPgError(
      asRole(t.db, 'bz_operator', (tx) => tx.execute(sql`update app.invoice set status = 'paid' where period = '2026-11-01'`)),
      'P0001', // BEFORE 트리거(D-034)가 RLS WITH CHECK(void만)보다 먼저 막는다
    );
    await asRole(t.db, 'bz_operator', (tx) => tx.execute(sql`update app.invoice set status = 'void' where period = '2026-11-01'`));
    await expectPgError(
      inTenant(t.db, jobsA, (tx) => tx.execute(sql`update app.invoice set subtotal_krw = 0, vat_krw = 0, total_krw = 0 where period = '2026-11-01'`), 'bz_jobs'),
      'P0001',
    );
  });
});
