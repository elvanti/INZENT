import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { CA1, CAO, SEED_M3 } from './fixtures-m3';
import { CODE_A, SEED_M10, TEAM_A } from './fixtures-m10';
import { invariantViolations } from './invariants';

// 0078 app.team_performance: 팀장은 팀원별, 팀원은 팀 합계. 숫자만 주고, 팀 밖 고객 계약은 세지 않는다
let t: TestDb;
let X: string; // TEAM_A 팀원(플래너)
const CX = '00000000-0000-4000-8000-0000000007c1';
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
  await t.pg.exec(SEED_M10);
  X = await asRole(t.db, 'bz_app', async (tx) => {
    const r = await tx.execute<{ user_id: string }>(
      sql`select user_id from app.signup_join('x@x.com', 'h', 'x@x.com', ${CODE_A}, ${TEAM_A}::uuid, null)`,
    );
    return r.rows[0]!.user_id;
  });
  await inTenant(t.db, ctx(TA, OA, 'owner'), async (tx) => {
    await tx.execute(sql`select app.place_member(${PA}, ${TEAM_A}, ${OA})`);
    await tx.execute(sql`select app.approve_join(${X}, 'planner', ${TEAM_A}, null)`);
    await tx.execute(sql`select app.appoint_team_lead(${TEAM_A}, ${PA}::uuid)`);
  });
  // 시드는 RLS 밖(테스트 관리자)에서 넣는다. 대표 고객(CAO)은 팀 밖이라 세지 않아야 한다
  await t.pg.exec(`
    insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, created_via)
      values ('${CX}', '${TA}', '${X}', '${X}', '엑스고객', 'manual');
    insert into app.policy (tenant_id, customer_id, product_name, contract_status, keep_status, contract_date, premium_krw) values
      ('${TA}', '${CA1}', '가', 'new', 'in_force', '2026-12-01', 10000),
      ('${TA}', '${CA1}', '나', 'new', 'lapsed', '2026-11-05', 20000),
      ('${TA}', '${CA1}', '제안', 'planned', 'in_force', '2026-12-02', 99999),
      ('${TA}', '${CX}', '다', 'new', 'terminated', '2026-12-03', 30000),
      ('${TA}', '${CAO}', '라', 'new', 'in_force', '2026-12-04', 40000);`);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

type Row = { planner_user_id: string | null; month: string; contract_count: number; premium_krw: string; lost_count: number };
const team = async (c: ReturnType<typeof ctx>) =>
  (
    await inTenant(t.db, c, (tx) =>
      tx.execute<Row>(sql`select * from app.team_performance('2026-11-01', '2027-01-01') order by month, planner_user_id`),
    )
  ).rows.map((r) => ({ ...r, premium_krw: Number(r.premium_krw) }));

describe('0078 팀 실적(app.team_performance)', () => {
  it('팀장은 팀원별로 달마다 본다(팀 밖 대표 고객·제안은 빼고)', SLOW, async () => {
    const rows = await team(ctx(TA, PA, 'team_lead'));
    expect(rows).toEqual(
      expect.arrayContaining([
        { planner_user_id: PA, month: '2026-11', contract_count: 1, premium_krw: 20000, lost_count: 1 },
        { planner_user_id: PA, month: '2026-12', contract_count: 1, premium_krw: 10000, lost_count: 0 },
        { planner_user_id: X, month: '2026-12', contract_count: 1, premium_krw: 30000, lost_count: 1 },
      ]),
    );
    expect(rows).toHaveLength(3);
  });

  it('팀원은 사람 구분 없는 팀 합계만 본다', SLOW, async () => {
    expect(await team(ctx(TA, X, 'planner'))).toEqual([
      { planner_user_id: null, month: '2026-11', contract_count: 1, premium_krw: 20000, lost_count: 1 },
      { planner_user_id: null, month: '2026-12', contract_count: 2, premium_krw: 40000, lost_count: 1 },
    ]);
  });

  it('팀이 없거나 설계사가 아니면 빈 결과, 다른 조직도 빈 결과', SLOW, async () => {
    expect(await team(ctx(TA, OA, 'owner'))).toEqual([]);
    expect(await team(ctx(TA, AA, 'admin'))).toEqual([]);
    expect(await team(ctx(TA, SA, 'assistant'))).toEqual([]);
    expect(await team(ctx(TB, OB, 'owner'))).toEqual([]);
  });

  it('보안 불변식 위반 없음(DEFINER search_path·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
