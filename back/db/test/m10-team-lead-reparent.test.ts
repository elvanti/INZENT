import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, freshDb, type TestDb } from './harness';
import { ctx, inTenant, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CODE_A, SEED_M10, TEAM_A } from './fixtures-m10';

// 팀장을 임명하면 그 팀 팀원이 새 팀장 아래로 들어간다(0053 app.appoint_team_lead, 2026-12-11 결정)
let t: TestDb;
let X: string; // 팀 안에서 SA 아래에 있는 플래너
let Y: string; // 팀장 없을 때 승인돼 상위자가 빈 플래너
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M10);
  const join = (email: string) =>
    asRole(t.db, 'bz_app', async (tx) => {
      const r = await tx.execute<{ user_id: string }>(
        sql`select user_id from app.signup_join(${email}, 'h', ${email}, ${CODE_A}, ${TEAM_A}::uuid, null)`,
      );
      return r.rows[0]!.user_id;
    });
  X = await join('x@x.com');
  Y = await join('y@x.com');
  await inTenant(t.db, owner, async (tx) => {
    await tx.execute(sql`select app.place_member(${SA}, ${TEAM_A}, null)`);
    await tx.execute(sql`select app.place_member(${PA}, ${TEAM_A}, ${OA})`);
    await tx.execute(sql`select app.approve_join(${X}, 'planner', ${TEAM_A}, ${SA})`);
    await tx.execute(sql`select app.approve_join(${Y}, 'planner', ${TEAM_A}, null)`);
  });
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const owner = ctx(TA, OA, 'owner');
const appoint = (user: string) =>
  inTenant(t.db, owner, (tx) => tx.execute(sql`select app.appoint_team_lead(${TEAM_A}, ${user}::uuid)`));
const parents = async () =>
  Object.fromEntries(
    (
      await t.pg.query<{ user_id: string; parent_user_id: string | null }>(
        'select user_id, parent_user_id from app.membership where tenant_id = $1 and team_id = $2',
        [TA, TEAM_A],
      )
    ).rows.map((r) => [r.user_id, r.parent_user_id]),
  );

describe('팀장 임명 → 팀원 재배치', () => {
  it('상위자가 없는 팀원은 새 팀장 아래로, 팀 안 하이어라키(X → SA)는 그대로', async () => {
    expect(await parents()).toEqual({ [SA]: null, [PA]: OA, [X]: SA, [Y]: null });
    await appoint(PA);
    expect(await parents()).toEqual({ [SA]: PA, [PA]: OA, [X]: SA, [Y]: PA });
  });

  it('팀장을 바꾸면 이전 팀장과 그 아래 사람이 새 팀장 아래로. 새 팀장은 팀 밖 윗사람(OA) 아래로', async () => {
    await appoint(SA); // SA 의 윗사람 PA 는 팀 안이라 건너뛰고 OA 로
    expect(await parents()).toEqual({ [SA]: OA, [PA]: SA, [X]: SA, [Y]: SA });
    const roles = await t.pg.query<{ user_id: string; role: string }>(
      'select user_id, role::text from app.membership where tenant_id = $1 and user_id = any($2)',
      [TA, [PA, SA]],
    );
    expect(Object.fromEntries(roles.rows.map((r) => [r.user_id, r.role]))).toEqual({
      [PA]: 'planner',
      [SA]: 'team_lead',
    });
  });
});
