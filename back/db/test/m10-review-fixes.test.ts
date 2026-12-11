import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, type TestDb } from './harness';
import { asUser, ctx, inTenant, NEW, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CODE_A, SEED_M10, TEAM_A } from './fixtures-m10';

// PR #23 리뷰 반영(0057): 팀장 범위의 NULL 비교, 승인 상위자, 다시 신청 시각, 초대 수락, 쿠폰 자격, 대표 삭제
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M10);
  await inTenant(t.db, owner, async (tx) => {
    await tx.execute(sql`select app.place_member(${SA}, ${TEAM_A}, null)`);
    await tx.execute(sql`select app.appoint_team_lead(${TEAM_A}, ${PA})`);
  });
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const owner = ctx(TA, OA, 'owner');
const lead = ctx(TA, PA, 'team_lead');
const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
const member = async (userId: string) =>
  (
    await q<{ role: string; status: string; team_id: string | null; parent_user_id: string | null }>(
      'select role::text, status, team_id, parent_user_id from app.membership where tenant_id = $1 and user_id = $2',
      [TA, userId],
    )
  )[0];
const signupJoin = (email: string, team: string | null, parent: string | null = null) =>
  asRole(t.db, 'bz_app', async (tx) => {
    const r = await tx.execute<{ user_id: string }>(
      sql`select user_id from app.signup_join(${email}, 'h', ${email}, ${CODE_A}, ${team}::uuid, ${parent}::uuid)`,
    );
    return r.rows[0]!.user_id;
  });
const as = (c: typeof owner, text: ReturnType<typeof sql>) => inTenant(t.db, c, (tx) => tx.execute(text));

describe('팀장 범위: 팀 없는 신청·배치', () => {
  it('팀장은 팀 없는 신청을 거절하지 못하고(42501), 대표는 거절한다', async () => {
    const u = await signupJoin('r1@x.com', null);
    await expectPgError(as(lead, sql`select app.reject_join(${u})`), '42501');
    await as(owner, sql`select app.reject_join(${u})`);
    expect((await member(u))!.status).toBe('left');
  });

  it('팀장은 자기 팀원을 "팀 없음"으로 옮기지 못한다(42501)', async () => {
    await expectPgError(as(lead, sql`select app.place_member(${SA}, null, null)`), '42501');
    expect((await member(SA))!.team_id).toBe(TEAM_A);
  });
});

describe('승인 상위자', () => {
  it('상위자를 안 넘기고 신청한 팀 그대로면 가입자가 고른 상위자를 지킨다', async () => {
    const u = await signupJoin('p1@x.com', TEAM_A, SA);
    await as(owner, sql`select app.approve_join(${u}, 'planner', ${TEAM_A}, null)`);
    expect(await member(u)).toMatchObject({ status: 'active', parent_user_id: SA });
  });

  it('팀도 상위자도 없으면 활성 대표가 1명일 때 그 대표 아래', async () => {
    const u = await signupJoin('p2@x.com', null);
    await as(owner, sql`select app.approve_join(${u}, 'planner', null, null)`);
    expect(await member(u)).toMatchObject({ team_id: null, parent_user_id: OA });
  });

  it('넘긴 상위자가 활성 구성원이 아니면 23514', async () => {
    const u = await signupJoin('p3@x.com', null);
    await expectPgError(as(owner, sql`select app.approve_join(${u}, 'planner', null, ${NEW}::uuid)`), '23514');
  });
});

describe('다시 신청·초대 수락', () => {
  it('거절 뒤 다시 신청하면 신청 시각이 새로 찍힌다', async () => {
    const u = await signupJoin('again@x.com', TEAM_A);
    await as(owner, sql`select app.reject_join(${u})`);
    await t.pg.query(`update app.membership set requested_at = '2026-01-01' where tenant_id = $1 and user_id = $2`, [TA, u]);
    await asUser(t.db, u, (tx) => tx.execute(sql`select app.request_join(${CODE_A}, ${TEAM_A}::uuid, null)`));
    const [r] = await q<{ y: number; status: string }>(
      'select extract(year from requested_at)::int y, status from app.membership where tenant_id = $1 and user_id = $2',
      [TA, u],
    );
    expect(r).toEqual({ y: new Date().getFullYear(), status: 'pending' });
  });

  it('코드로 먼저 신청(pending)한 사람도 유효한 이메일 초대를 수락하면 초대 역할로 활성', async () => {
    await asUser(t.db, NEW, (tx) => tx.execute(sql`select app.request_join(${CODE_A}, ${TEAM_A}::uuid, null)`));
    await t.pg.query(
      `insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
       values ($1, 'new@x.com', 'assistant', decode('b7', 'hex'), now() + interval '1 day', $2)`,
      [TA, OA],
    );
    await asUser(t.db, NEW, (tx) => tx.execute(sql`select * from app.accept_invitation(decode('b7', 'hex'))`));
    expect(await member(NEW)).toMatchObject({ role: 'assistant', status: 'active', team_id: TEAM_A });
  });
});

describe('쿠폰·대표', () => {
  it('팀장으로 임명돼도 쿠폰을 받을 수 있다', async () => {
    const ok = await t.pg.transaction(async (tx) => {
      await tx.query(`select set_config('app.tenant_id', $1, true)`, [TA]); // 자격 함수는 bz_owner(FORCE RLS)로 돈다
      return (await tx.query<{ ok: boolean }>('select app.coupon_member_ok($1, $2) ok', [TA, PA])).rows[0]!.ok;
    });
    expect(ok).toBe(true);
  });

  it('하나뿐인 활성 대표의 구성원 행은 지울 수 없다(커밋 때 42501)', async () => {
    await expectPgError(
      t.pg.query(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, OA]),
      '42501',
    );
    expect((await member(OA))!.role).toBe('owner');
  });
});
