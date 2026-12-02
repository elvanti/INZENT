import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUser, membership } from './support/schema/app';
import { affected, asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, asUser, ctx, inTenant, NEW, OA, OB, PA, SA, SEED_M2, STAFF, TA, TB } from './fixtures-m2';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});
const n = (r: { rows: unknown[] }) => r.rows.length;
const admin = ctx(TA, AA, 'admin');
const owner = ctx(TA, OA, 'owner');
const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');

describe('signup_solo (D-001a: 개인 가입 = 1인 조직 테넌트)', () => {
  it('bz_app이 컨텍스트 없이 호출 → 사용자·solo 테넌트·owner 멤버십 생성, 끝나면 컨텍스트 비움', SLOW, async () => {
    const out = await asRole(t.db, 'bz_app', async (tx) => {
      const r = await tx.execute<{ user_id: string; tenant_id: string }>(
        sql`select * from app.signup_solo('Solo@X.com', 'argon2id$h', '김설계')`,
      );
      const c = await tx.execute<{ t: string; u: string; r: string }>(
        sql`select current_setting('app.tenant_id', true) t, current_setting('app.user_id', true) u, current_setting('app.role', true) r`,
      );
      return { ids: r.rows[0]!, ctx: c.rows[0] };
    });
    expect(out.ctx).toEqual({ t: '', u: '', r: '' });
    const row = await t.pg.query(
      `select t.kind, t.name, m.role, m.status, m.joined_at is not null joined, u.email::text email
         from app.membership m join app.tenant t on t.id = m.tenant_id join app.app_user u on u.id = m.user_id
        where m.user_id = $1 and m.tenant_id = $2`,
      [out.ids.user_id, out.ids.tenant_id],
    );
    expect(row.rows).toEqual([{ kind: 'solo', name: '김설계', role: 'owner', status: 'active', joined: true, email: 'Solo@X.com' }]);
  });

  it('이메일 중복(대소문자 무시) → 23505', SLOW, async () => {
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.signup_solo('PA@x.com', 'h', 'dup')`)), '23505');
  });

  it('이미 컨텍스트가 있으면 거부(로그인 전 전용)', SLOW, async () => {
    await expectPgError(inTenant(t.db, admin, (tx) => tx.execute(sql`select app.signup_solo('z@x.com', 'h', 'z')`)), 'P0001');
  });

  it('bz_jobs·bz_operator는 실행 권한 없음', SLOW, async () => {
    for (const r of ['bz_jobs', 'bz_operator'] as const)
      await expectPgError(asRole(t.db, r, (tx) => tx.execute(sql`select app.signup_solo('q@x.com', 'h', 'q')`)), '42501');
  });
});

describe('권한 승격 차단', () => {
  const addMember = (role: string, user = NEW) =>
    sql`insert into app.membership (tenant_id, user_id, role, status) values (${TA}, ${user}, ${role}::app.tenant_role, 'invited')`;

  it('admin은 planner를 추가할 수 있다', SLOW, async () => {
    await inTenant(t.db, admin, (tx) => tx.execute(addMember('planner')));
    await t.pg.query(`delete from app.membership where user_id = $1`, [NEW]);
  });

  it('admin이 owner 멤버십 추가 → 거부', SLOW, async () => {
    await expectPgError(inTenant(t.db, admin, (tx) => tx.execute(addMember('owner'))), '42501');
  });

  it('admin이 자기 역할을 owner로 → 거부', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, admin, (tx) => tx.execute(sql`update app.membership set role = 'owner' where user_id = ${AA}`)),
      '42501',
    );
  });

  it('admin은 owner 행을 바꿀 수 없다(D-030 트리거 → 42501)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, admin, (tx) => tx.execute(sql`update app.membership set status = 'suspended' where user_id = ${OA}`)),
      '42501',
    );
  });

  it('owner는 admin을 정지할 수 있다', SLOW, async () => {
    try {
      const r = await inTenant(t.db, owner, (tx) => tx.execute(sql`update app.membership set status = 'suspended' where user_id = ${AA}`));
      expect(affected(r)).toBe(1);
      const s = await t.pg.query<{ status: string }>(`select status from app.membership where tenant_id = $1 and user_id = $2`, [TA, AA]);
      expect(s.rows[0]!.status).toBe('suspended');
    } finally {
      await t.pg.query(`update app.membership set status = 'active' where tenant_id = $1 and user_id = $2`, [TA, AA]);
    }
  });

  it.each([
    ['planner 멤버 추가', planner],
    ['assistant 멤버 추가', assistant],
  ])('%s → 거부', SLOW, async (_n, c) => {
    await expectPgError(inTenant(t.db, c, (tx) => tx.execute(addMember('planner'))), '42501');
  });

  it('assistant 자기 배정 → 거부, 해제 되돌리기 → 0행', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, assistant, (tx) =>
        tx.execute(sql`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values (${TA}, ${SA}, ${OA})`),
      ),
      '42501',
    );
    const r = await inTenant(t.db, assistant, (tx) => tx.execute(sql`update app.assistant_assignment set revoked_at = null`));
    expect(affected(r)).toBe(0);
  });

  it('초대: planner 거부, admin은 created_by가 본인일 때만', SLOW, async () => {
    const inv = (by: string) =>
      sql`insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
          values (${TA}, 'n@x.com', 'planner', '\\x09'::bytea, now() + interval '1 day', ${by})`;
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(inv(PA))), '42501');
    await expectPgError(inTenant(t.db, admin, (tx) => tx.execute(inv(OA))), '42501');
    await inTenant(t.db, admin, (tx) => tx.execute(inv(AA)));
  });

  it('기능 플래그: planner·admin 모두 쓰기 권한 없음(D-027, 상세는 m2-review.test.ts)', SLOW, async () => {
    const flip = sql`update app.tenant_feature_flag set enabled = false where key = 'demo'`;
    for (const c of [planner, admin]) await expectPgError(inTenant(t.db, c, (tx) => tx.execute(flip)), '42501');
  });

  it('다른 테넌트로 멤버 추가 → 거부', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, admin, (tx) =>
        tx.execute(sql`insert into app.membership (tenant_id, user_id, role, status) values (${TB}, ${NEW}, 'planner', 'invited')`),
      ),
      '42501',
    );
  });
});

describe('최종 리뷰 회귀', () => {
  it('I2: 폐기된 세션을 되살릴 수 없다(revoked_at·revoke_reason은 한 번 정해지면 고정)', SLOW, async () => {
    await asUser(t.db, PA, (tx) => tx.execute(sql`update app.auth_session set revoked_at = now(), revoke_reason = 'refresh_reuse'`));
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`update app.auth_session set revoked_at = null, revoke_reason = null`)),
      'P0001',
    );
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`update app.auth_session set revoke_reason = 'logout'`)),
      'P0001',
    );
    // 되살릴 수 없으므로 시드를 새 세션으로 바꿔 둔다(다른 테스트용)
    await t.pg.query(`delete from app.auth_session where user_id = $1`, [PA]);
    await t.pg.query(`insert into app.auth_session (user_id, active_tenant_id, expires_at) values ($1, $2, now() + interval '30 days')`, [PA, TA]);
  });

  it('I3: admin은 멤버를 invited·joined_at 없음으로만 추가(동의 없는 활성 가입 금지)', SLOW, async () => {
    for (const q of [
      sql`insert into app.membership (tenant_id, user_id, role, status) values (${TA}, ${NEW}, 'planner', 'active')`,
      sql`insert into app.membership (tenant_id, user_id, role, status, joined_at) values (${TA}, ${NEW}, 'planner', 'invited', now())`,
    ])
      await expectPgError(inTenant(t.db, admin, (tx) => tx.execute(q)), '42501');
  });
});

describe('비밀 열은 bz_app이 읽을 수 없다', () => {
  it.each([
    ['app_user.password_hash', sql`select password_hash from app.app_user`],
    ['invitation.token_hash', sql`select token_hash from app.invitation`],
    ['user_totp.secret_kms_enc', sql`select secret_kms_enc from app.user_totp`],
    ['mfa_recovery_code.code_hash', sql`select code_hash from app.mfa_recovery_code`],
    ['password_reset_token', sql`select id from app.password_reset_token`],
  ])('%s → 42501', SLOW, async (_n, q) => {
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(q)), '42501');
  });

  it('Drizzle 정의는 비밀 열을 빼서 select()가 bz_app으로 돈다', SLOW, async () => {
    const rows = await asUser(t.db, PA, (tx) => tx.select().from(appUser));
    expect(rows.map((r) => r.email)).toEqual(['pa@x.com']);
    expect(rows[0]).not.toHaveProperty('passwordHash');
  });
});

describe('로그인 후·테넌트 선택 전(withUser): 본인 범위', () => {
  it('내 계정·내 멤버십·소속 테넌트만', SLOW, async () => {
    const got = await asUser(t.db, PA, async (tx) => ({
      users: n(await tx.execute(sql`select id from app.app_user`)),
      mems: (await tx.select().from(membership)).map((m) => m.tenantId),
      tenants: (await tx.execute<{ id: string }>(sql`select id from app.tenant`)).rows.map((r) => r.id),
    }));
    expect(got).toEqual({ users: 1, mems: [TA], tenants: [TA] });
  });

  it('세션: 본인 것만 보이고, 소속 아닌 테넌트로 전환 거부', SLOW, async () => {
    expect(await asUser(t.db, PA, async (tx) => n(await tx.execute(sql`select id from app.auth_session`)))).toBe(1);
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`update app.auth_session set active_tenant_id = ${TB}`)),
      '42501',
    );
    const ok = await asUser(t.db, PA, (tx) => tx.execute(sql`update app.auth_session set active_tenant_id = ${TA}, last_seen_at = now()`));
    expect(affected(ok)).toBe(1);
  });

  it('TOTP·백업 코드: 본인 행의 비밀 아닌 열만', SLOW, async () => {
    expect(await asUser(t.db, PA, async (tx) => n(await tx.execute(sql`select confirmed_at from app.user_totp`)))).toBe(1);
    expect(await asUser(t.db, OB, async (tx) => n(await tx.execute(sql`select confirmed_at from app.user_totp`)))).toBe(0);
    expect(await asUser(t.db, PA, async (tx) => n(await tx.execute(sql`select used_at from app.mfa_recovery_code`)))).toBe(1);
  });
});

describe('테넌트 안', () => {
  it('admin은 같은 테넌트 구성원 계정만 본다', SLOW, async () => {
    const ids = await inTenant(t.db, admin, async (tx) =>
      (await tx.execute<{ id: string }>(sql`select id from app.app_user order by id`)).rows.map((r) => r.id),
    );
    expect(ids).toEqual([OA, AA, PA, SA].sort());
  });

  it('feature_enabled: 테넌트 덮어쓰기 > 기본값 > false', SLOW, async () => {
    const q = sql`select app.feature_enabled(app.current_tenant(), 'demo') d, app.feature_enabled(app.current_tenant(), 'beta') b,
                         app.feature_enabled(app.current_tenant(), 'nope') x`;
    expect((await inTenant(t.db, planner, (tx) => tx.execute(q))).rows[0]).toEqual({ d: true, b: true, x: false });
    expect((await inTenant(t.db, ctx(TB, OB, 'owner'), (tx) => tx.execute(q))).rows[0]).toEqual({ d: false, b: true, x: false });
  });
});

describe('운영자·배치', () => {
  it('bz_operator: 테넌트 전체, 계정은 비밀 아닌 열만, 인증 테이블 권한 없음, 지원 승인은 본인 것만', SLOW, async () => {
    const got = await asUser(t.db, STAFF, async (tx) => ({
      tenants: n(await tx.execute(sql`select id from app.tenant`)),
      users: n(await tx.execute(sql`select id, email from app.app_user`)),
      grants: n(await tx.execute(sql`select id from app.support_access_grant`)),
    }), 'bz_operator');
    const all = async (q: string) => (await t.pg.query<{ n: number }>(q)).rows[0]!.n; // 슈퍼유저(RLS 우회) 기준
    expect(got).toEqual({
      tenants: await all('select count(*)::int n from app.tenant'),
      users: await all('select count(*)::int n from app.app_user'),
      grants: 2,
    });
    await expectPgError(asUser(t.db, STAFF, (tx) => tx.execute(sql`select password_hash from app.app_user`), 'bz_operator'), '42501');
    await expectPgError(asUser(t.db, STAFF, (tx) => tx.execute(sql`select id from app.auth_session`), 'bz_operator'), '42501');
    expect(await asUser(t.db, OB, async (tx) => n(await tx.execute(sql`select id from app.support_access_grant`)), 'bz_operator')).toBe(0);
  });

  it('bz_jobs: 테넌트 목록(순회용)만, 멤버십 권한 없음', SLOW, async () => {
    const total = (await t.pg.query<{ n: number }>('select count(*)::int n from app.tenant')).rows[0]!.n;
    expect(await asRole(t.db, 'bz_jobs', async (tx) => n(await tx.execute(sql`select id, status, purge_after from app.tenant`)))).toBe(total);
    await expectPgError(asRole(t.db, 'bz_jobs', (tx) => tx.execute(sql`select user_id from app.membership`)), '42501');
  });
});
