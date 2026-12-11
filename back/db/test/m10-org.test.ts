import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { affected, asRole, expectPgError, freshDb, type TestDb } from './harness';
import { AA, asUser, ctx, inTenant, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { CODE_A, CODE_B, SEED_M10, TEAM_A } from './fixtures-m10';

// 0057 조직·팀·구성원, 0058 1일 통계(설계 docs/superpowers/specs/2026-12-09-org-signup-design.md)
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M10);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const owner = ctx(TA, OA, 'owner');
const admin = ctx(TA, AA, 'admin');
const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const lead = ctx(TA, PA, 'team_lead'); // 팀장 임명 뒤의 PA

const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
const memberOf = async (userId: string, tenantId = TA) =>
  (
    await q<{ role: string; status: string; team_id: string | null; parent_user_id: string | null }>(
      'select role::text, status, team_id, parent_user_id from app.membership where tenant_id = $1 and user_id = $2',
      [tenantId, userId],
    )
  )[0];
const officers = async (tenantId = TA) =>
  (
    await q<{ user_id: string; office: string }>(
      'select user_id, office from app.tenant_officer where tenant_id = $1 order by office, user_id',
      [tenantId],
    )
  ).map((r) => `${r.office}:${r.user_id}`);
const signupJoin = (email: string, team: string | null = TEAM_A, code = CODE_A) =>
  asRole(t.db, 'bz_app', async (tx) => {
    const r = await tx.execute<{ user_id: string }>(
      sql`select user_id from app.signup_join(${email}, 'h', ${email}, ${code}, ${team}::uuid, null)`,
    );
    return r.rows[0]!.user_id;
  });

describe('직책(대표·관리자) 거울', () => {
  it('지금 있는 대표·관리자가 tenant_officer 에 있다(트리거)', async () => {
    expect(await officers()).toEqual([`admin:${AA}`, `owner:${OA}`]);
    expect(await officers(TB)).toEqual([`owner:${OB}`]);
  });
});

describe('조직 만들기 가입(signup_org)', () => {
  it('사람 + 조직(org) + 대표 + 조직 코드 + 직책 한 번에', async () => {
    const r = await asRole(t.db, 'bz_app', (tx) =>
      tx.execute<{ user_id: string; tenant_id: string }>(
        sql`select * from app.signup_org('org@x.com', 'h', '김대표', ' 새 지점 ', 'CCCC4444')`,
      ),
    );
    const { user_id, tenant_id } = r.rows[0]!;
    expect(await q('select kind, name from app.tenant where id = $1', [tenant_id])).toEqual([
      { kind: 'org', name: '새 지점' },
    ]);
    expect(await memberOf(user_id, tenant_id)).toMatchObject({ role: 'owner', status: 'active' });
    expect(await q('select code from app.tenant_join_code where tenant_id = $1', [tenant_id])).toEqual([
      { code: 'CCCC4444' },
    ]);
    expect(await officers(tenant_id)).toEqual([`owner:${user_id}`]);
  });

  it('조직 이름이 비면 22023, 코드가 겹치면 23505, 형식이 틀리면 23514', async () => {
    const call = (email: string, org: string, code: string) =>
      asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.signup_org(${email}, 'h', 'n', ${org}, ${code})`));
    await expectPgError(call('o2@x.com', '  ', 'DDDD5555'), '22023');
    await expectPgError(call('o3@x.com', 'X', CODE_A), '23505');
    await expectPgError(call('o4@x.com', 'X', 'IIII0000'), '23514');
  });
});

describe('코드 미리보기·상위자 후보(로그인 전)', () => {
  it('조직 이름과 팀 목록(첫 줄 = 팀 없음). 개인 조직·없는 코드는 빈 결과', async () => {
    const preview = (code: string) =>
      asRole(t.db, 'bz_app', async (tx) => (await tx.execute(sql`select * from app.join_preview(${code})`)).rows);
    expect(await preview(CODE_A)).toEqual([
      { tenant_id: TA, tenant_name: 'A 지점', team_id: null, team_name: null },
      { tenant_id: TA, tenant_name: 'A 지점', team_id: TEAM_A, team_name: 'A1팀' },
    ]);
    expect(await preview(CODE_B)).toEqual([]);
    expect(await preview('ZZZZ9999')).toEqual([]);
  });

  it('상위자 후보는 활성 구성원의 이름만(이메일 없음)', async () => {
    const rows = await asRole(
      t.db,
      'bz_app',
      async (tx) => (await tx.execute(sql`select * from app.join_team_members(${CODE_A}, null)`)).rows,
    );
    expect(rows.map((r) => Object.keys(r).sort())).toContainEqual(['name', 'user_id']);
    expect(rows.map((r) => r.name).sort()).toEqual(['AA', 'OA', 'PA', 'SA']);
  });
});

describe('조직 코드 권한', () => {
  it('보조는 코드를 못 보고, 플래너는 본다', async () => {
    const read = (c: typeof owner) =>
      inTenant(t.db, c, async (tx) => (await tx.execute(sql`select code from app.tenant_join_code`)).rows);
    expect(await read(assistant)).toEqual([]);
    expect(await read(planner)).toEqual([{ code: CODE_A }]);
  });

  it('다시 발급은 대표만(관리자·플래너는 0행), 발급한 사람은 자기 자신만', async () => {
    const rotate = (c: typeof owner, by = c.userId) =>
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`update app.tenant_join_code set code = 'EEEE6666', rotated_by = ${by}, rotated_at = now()`),
      );
    expect(affected(await rotate(admin))).toBe(0);
    expect(affected(await rotate(planner))).toBe(0);
    await expectPgError(rotate(owner, AA), '42501');
    expect(affected(await rotate(owner))).toBe(1);
    await t.pg.query(`update app.tenant_join_code set code = '${CODE_A}' where tenant_id = '${TA}'`);
  });
});

describe('팀·팀장', () => {
  it('팀은 대표·관리자가 만든다. 플래너는 42501, 팀장 칸은 직접 못 쓴다', async () => {
    await inTenant(t.db, admin, (tx) => tx.execute(sql`insert into app.team (tenant_id, name) values (${TA}, 'A2팀')`));
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`insert into app.team (tenant_id, name) values (${TA}, 'X')`)),
      '42501',
    );
    await expectPgError(
      inTenant(t.db, owner, (tx) => tx.execute(sql`update app.team set leader_user_id = ${PA}`)),
      '42501',
    );
  });

  it('팀장 임명은 대표만. 임명되면 역할이 팀장, 그 팀 소속', async () => {
    const appoint = (c: typeof owner, user: string | null) =>
      inTenant(t.db, c, (tx) => tx.execute(sql`select app.appoint_team_lead(${TEAM_A}, ${user}::uuid)`));
    await expectPgError(appoint(admin, PA), '42501');
    await expectPgError(appoint(owner, AA), '42501'); // 관리자는 팀장이 될 수 없다
    await appoint(owner, PA);
    expect(await memberOf(PA)).toMatchObject({ role: 'team_lead', team_id: TEAM_A });
  });

  it('팀장은 자기 팀 이름·설명을 고치고, 팀장 역할은 구성원 수정으로 바꿀 수 없다', async () => {
    const r = await inTenant(t.db, lead, (tx) =>
      tx.execute(sql`update app.team set description = '1팀' where id = ${TEAM_A}`),
    );
    expect(affected(r)).toBe(1);
    await expectPgError(
      inTenant(t.db, owner, (tx) => tx.execute(sql`update app.membership set role = 'planner' where user_id = ${PA}`)),
      '42501',
    );
  });
});

describe('참여 신청·승인·거절·배치', () => {
  let n1: string;
  let n2: string;
  const otherTeam = async () =>
    (await q<{ id: string }>(`select id from app.team where tenant_id = $1 and name = 'A2팀'`, [TA]))[0]!.id;

  it('참여 가입은 승인 대기, 개인 조직은 생기지 않는다. 없는 코드는 P0001', async () => {
    n1 = await signupJoin('n1@x.com');
    expect(await memberOf(n1)).toMatchObject({ role: 'planner', status: 'pending', team_id: TEAM_A });
    expect(await q('select count(*)::int c from app.membership where user_id = $1', [n1])).toEqual([{ c: 1 }]);
    await expectPgError(signupJoin('n9@x.com', null, 'ZZZZ9999'), 'P0001');
  });

  it('팀장은 자기 팀 신청자만 보고, 자기 팀으로 플래너·보조로만 승인한다. 상위자 기본값 = 팀장', async () => {
    n2 = await signupJoin('n2@x.com', await otherTeam());
    const seen = await inTenant(t.db, lead, async (tx) =>
      (await tx.execute<{ id: string }>(sql`select id from app.app_user where id in (${n1}, ${n2})`)).rows.map((r) => r.id),
    );
    expect(seen).toEqual([n1]);

    const approve = (c: typeof owner, user: string, role: string, team: string | null) =>
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`select app.approve_join(${user}, ${role}::app.tenant_role, ${team}::uuid, null)`),
      );
    await expectPgError(approve(lead, n2, 'planner', await otherTeam()), '42501');
    await expectPgError(approve(lead, n1, 'admin', TEAM_A), '42501');
    // 컨텍스트 역할을 owner 로 속여도 실제 역할(보조)로 판정한다
    await expectPgError(approve(ctx(TA, SA, 'owner'), n1, 'planner', TEAM_A), '42501');
    await approve(lead, n1, 'planner', TEAM_A);
    expect(await memberOf(n1)).toMatchObject({ status: 'active', team_id: TEAM_A, parent_user_id: PA });
  });

  it('거절하면 이탈(left), 다시 신청하면 승인 대기로', async () => {
    await expectPgError(
      inTenant(t.db, assistant, (tx) => tx.execute(sql`select app.reject_join(${n2})`)),
      '42501',
    );
    await inTenant(t.db, owner, (tx) => tx.execute(sql`select app.reject_join(${n2})`));
    expect(await memberOf(n2)).toMatchObject({ status: 'left' });
    await asUser(t.db, n2, (tx) => tx.execute(sql`select app.request_join(${CODE_A}, null, null)`));
    expect(await memberOf(n2)).toMatchObject({ status: 'pending', team_id: null });
  });

  it('승인 대기는 구성원 수정으로 바꿀 수 없다(함수만)', async () => {
    await expectPgError(
      inTenant(t.db, owner, (tx) => tx.execute(sql`update app.membership set status = 'active' where user_id = ${n2}`)),
      '42501',
    );
  });

  it('배치: 팀장은 자기 팀 안에서만, 순환은 23514', async () => {
    const place = (c: typeof owner, user: string, team: string | null, parent: string | null) =>
      inTenant(t.db, c, (tx) => tx.execute(sql`select app.place_member(${user}, ${team}::uuid, ${parent}::uuid)`));
    await place(lead, n1, TEAM_A, null);
    expect(await memberOf(n1)).toMatchObject({ team_id: TEAM_A, parent_user_id: null });
    await expectPgError(place(lead, n1, await otherTeam(), null), '42501');
    await expectPgError(place(lead, PA, TEAM_A, null), '42501'); // 자기 자신
    await place(owner, n1, TEAM_A, PA);
    await expectPgError(place(owner, PA, TEAM_A, n1), '23514');
    await expectPgError(place(owner, PA, null, null), '42501'); // 팀장은 임명으로만 옮긴다
  });
});

describe('대표·관리자 여러 명(set_officer)', () => {
  const set = (c: typeof owner, user: string, office: string | null) =>
    inTenant(t.db, c, (tx) => tx.execute(sql`select app.set_officer(${user}, ${office})`));

  it('대표가 대표를 더 임명하고 해임한다. 직책 거울이 따라간다', async () => {
    await set(owner, AA, 'owner');
    expect(await officers()).toEqual([`owner:${OA}`, `owner:${AA}`]); // user_id 순
    await set(owner, AA, null);
    expect(await memberOf(AA)).toMatchObject({ role: 'planner' });
    expect(await officers()).toEqual([`owner:${OA}`]);
    await set(owner, AA, 'admin');
    expect(await officers()).toEqual([`admin:${AA}`, `owner:${OA}`]);
  });

  it('관리자는 임명하지 못하고, 자기 자신은 바꾸지 못한다', async () => {
    await expectPgError(set(admin, SA, 'admin'), '42501');
    await expectPgError(set(owner, OA, null), '42501');
  });

  it('팀장을 직책으로 올리면 팀장 자리가 빈다', async () => {
    await set(owner, PA, 'admin');
    expect(await q('select leader_user_id from app.team where id = $1', [TEAM_A])).toEqual([{ leader_user_id: null }]);
    await set(owner, PA, null);
  });

  it('활성 대표는 늘 1명 이상(커밋 때 검사, DEFINER·운영 경로 포함)', async () => {
    await expectPgError(
      t.pg.query(`update app.membership set role = 'planner' where tenant_id = '${TB}' and user_id = '${OB}'`),
      '42501',
    );
    expect(await memberOf(OB, TB)).toMatchObject({ role: 'owner' });
  });
});

describe('1일 통계(0058)', () => {
  it('구성원은 자기 조직만 읽고 쓰지 못한다. 배치는 같은 날을 덮어쓴다', async () => {
    expect(
      await inTenant(t.db, assistant, async (tx) => (await tx.execute(sql`select tenant_id from app.tenant_daily_stat`)).rows),
    ).toEqual([{ tenant_id: TA }]);
    await expectPgError(
      inTenant(t.db, owner, (tx) =>
        tx.execute(sql`insert into app.tenant_daily_stat (tenant_id, day, metric, value) values (${TA}, '2026-12-02', 'customer_count', 1)`),
      ),
      '42501',
    );
    const upsert = (v: number) =>
      inTenant(
        t.db,
        owner,
        (tx) =>
          tx.execute(sql`insert into app.tenant_daily_stat (tenant_id, day, metric, value) values (${TA}, '2026-12-01', 'customer_count', ${v})
            on conflict (tenant_id, metric, day) do update set value = excluded.value, computed_at = now()`),
        'bz_jobs',
      );
    await upsert(5);
    expect(
      await q(`select value::int v from app.tenant_daily_stat where tenant_id = $1 and day = '2026-12-01'`, [TA]),
    ).toEqual([{ v: 5 }]);
  });

  it('없는 지표는 23503, 지표는 행으로 더한다', async () => {
    await expectPgError(
      t.pg.query(`insert into app.tenant_daily_stat (tenant_id, day, metric, value) values ('${TA}', '2026-12-01', 'nope', 1)`),
      '23503',
    );
    expect(await q('select key from ref.stat_metric order by sort')).toEqual([
      { key: 'customer_count' },
      { key: 'insured_count' },
      { key: 'retention_rate' },
    ]);
  });
});
