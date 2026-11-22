import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policy } from './support/schema/app';
import { insurer, insurerLine } from './support/schema/ref';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, CAO, CB1, FA, SEED_M3 } from './fixtures-m3';
import { INS_LIFE, INS_NL, PolA, SEED_M4 } from './fixtures-m4';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
  await t.pg.exec(SEED_M4);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const admin = ctx(TA, AA, 'admin');
const owner = ctx(TA, OA, 'owner');
type C = typeof planner;

const addPolicy = (c: C, v: { customer: string; contractor?: string; insured?: string; file?: string; premium?: number }) =>
  inTenant(t.db, c, async (tx) => {
    const r = await tx.execute<{ id: string }>(sql`
      insert into app.policy (tenant_id, customer_id, insurer_id, line, product_name, contractor_customer_id, insured_customer_id,
                              certificate_file_id, premium_krw)
      values (${TA}, ${v.customer}, ${INS_NL}, 'non_life', '운전자', ${v.contractor ?? null}, ${v.insured ?? null},
              ${v.file ?? null}, ${v.premium ?? 10000}) returning id`);
    return r.rows[0]!.id;
  });

describe('보험내역 가시성', () => {
  it('고객이 보이는 사람에게만 보인다', SLOW, async () => {
    await t.pg.query(
      `insert into app.policy (tenant_id, customer_id, product_name) values ($1, $2, '오너 고객 증권')`,
      [TA, CAO],
    );
    const seen = (c: C) =>
      inTenant(t.db, c, async (tx) =>
        (await tx.execute<{ c: string }>(sql`select distinct customer_id c from app.policy order by 1`)).rows.map((r) => r.c),
      );
    expect(await seen(planner)).toEqual([CA1]);
    expect(await seen(assistant)).toEqual([CA1]);
    expect(await seen(admin)).toEqual([CA1, CAO].sort());
  });
});

describe('보험내역 쓰기', () => {
  it('planner·배정 assistant는 자기(배정) 고객에게 추가, 수정마다 version +1', SLOW, async () => {
    const id = await addPolicy(planner, { customer: CA1, contractor: CA2, insured: CA1 });
    await addPolicy(assistant, { customer: CA2 });
    const upd = (c: C) =>
      inTenant(t.db, c, async (tx) =>
        (await tx.execute<{ version: number }>(sql`update app.policy set premium_krw = 20000 where id = ${id} returning version`)).rows,
      );
    expect(await upd(planner)).toEqual([{ version: 2 }]);
    expect(await upd(admin)).toEqual([]);
  });

  it.each([
    ['admin이 planner 고객에게 추가', admin, { customer: CA1 }],
    ['남의 고객을 계약자로 연결', planner, { customer: CA1, contractor: CAO }],
    ['남의 고객을 피보험자로 연결', planner, { customer: CA1, insured: CAO }],
    ['owner가 planner 고객에게 추가', owner, { customer: CA1 }],
  ])('%s → 거부', SLOW, async (_n, c, v) => {
    await expectPgError(addPolicy(c, v), '42501');
  });

  it('남의 파일을 증권 파일로 연결 → 거부(owner가 planner 파일을 자기 고객 증권에)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, owner, (tx) =>
        tx.execute(sql`insert into app.policy (tenant_id, customer_id, product_name, certificate_file_id)
                       values (${TA}, ${CAO}, 'x', ${FA})`),
      ),
      '42501',
    );
  });

  it('다른 테넌트 고객·음수 보험료는 DB가 막는다', SLOW, async () => {
    await expectPgError(
      t.pg.query(`insert into app.policy (tenant_id, customer_id, product_name) values ($1, $2, 'x')`, [TA, CB1]),
      '23503',
    );
    await expectPgError(addPolicy(planner, { customer: CA1, premium: -1 }), '23514');
  });

  it('고객·테넌트는 바꿀 수 없고 hard DELETE도 없다', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.policy set customer_id = ${CA2} where id = ${PolA}`)), '42501');
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`delete from app.policy where id = ${PolA}`)), '42501');
  });
});

describe('보험사 마스터', () => {
  it('앱은 읽기만, 운영자는 접수 정보(팩스번호·검증일)만 고친다', SLOW, async () => {
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`update ref.insurer_line set claim_fax_number = null`)), '42501');
    await asRole(t.db, 'bz_operator', (tx) =>
      tx.execute(sql`update ref.insurer_line set claim_fax_number = '0311112222', verified_at = '2026-11-18', claim_fax_mode = 'fixed'
                     where insurer_id = ${INS_LIFE} and line = 'life'`),
    );
    await expectPgError(asRole(t.db, 'bz_operator', (tx) => tx.execute(sql`update ref.insurer set name = 'x'`)), '42501');
    await expectPgError(asRole(t.db, 'bz_operator', (tx) => tx.execute(sql`delete from ref.insurer_line`)), '42501');
  });

  it('팩스번호는 숫자만, 검증일 없이 둘 수 없다', SLOW, async () => {
    await expectPgError(
      asRole(t.db, 'bz_operator', (tx) => tx.execute(sql`update ref.insurer_line set claim_fax_number = '02-123-4567' where insurer_id = ${INS_NL}`)),
      '23514',
    );
    await expectPgError(
      asRole(t.db, 'bz_operator', (tx) => tx.execute(sql`update ref.insurer_line set verified_at = null where insurer_id = ${INS_NL}`)),
      '23514',
    );
  });

  it('Drizzle 정의로 조회된다', SLOW, async () => {
    const r = await inTenant(t.db, planner, async (tx) => ({
      ins: await tx.select().from(insurer),
      lines: await tx.select().from(insurerLine),
      pols: await tx.select().from(policy),
    }));
    expect(r.ins.map((x) => x.shortName).sort()).toEqual(['가나손보', '다라생명']);
    expect(r.lines.length).toBe(2);
    expect(r.pols.find((p) => p.id === PolA)).toMatchObject({ customerId: CA1, premiumKrw: 35000, line: 'non_life' });
  });
});
