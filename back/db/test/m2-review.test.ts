import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { affected, asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, asUser, ctx, inTenant, NEW, OA, OB, PA, SA, SEED_M2, STAFF, TA, TB } from './fixtures-m2';

// PR #28 검수(review/PR-028_tenancy-auth.md) B1·B2·B3·T1 + D-026·D-027·D-030 회귀 테스트.
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const su = (q: string, p: unknown[] = []) => t.pg.query(q, p); // 슈퍼유저(RLS 우회): 준비·원복 전용
const admin = ctx(TA, AA, 'admin');
const owner = ctx(TA, OA, 'owner');
const n = (r: { rows: unknown[] }) => r.rows.length;

describe('B1: 구성원 열람은 active만 (D-026 3)', () => {
  it('admin이 다른 테넌트 사용자를 invited로 넣어도 그 사람의 email·phone·name은 0행', SLOW, async () => {
    await inTenant(t.db, admin, (tx) =>
      tx.execute(sql`insert into app.membership (tenant_id, user_id, role, status) values (${TA}, ${OB}, 'planner', 'invited')`),
    );
    try {
      const r = await inTenant(t.db, admin, (tx) => tx.execute(sql`select email, phone, name from app.app_user where id = ${OB}`));
      expect(n(r)).toBe(0);
    } finally {
      await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, OB]);
    }
  });

  it.each(['left', 'suspended'])('%s 구성원의 계정도 0행', SLOW, async (status) => {
    await su(`update app.membership set status = $1 where tenant_id = $2 and user_id = $3`, [status, TA, SA]);
    try {
      const r = await inTenant(t.db, admin, (tx) => tx.execute(sql`select id from app.app_user where id = ${SA}`));
      expect(n(r)).toBe(0);
    } finally {
      await su(`update app.membership set status = 'active' where tenant_id = $1 and user_id = $2`, [TA, SA]);
    }
  });
});

describe('B2: invited→active는 수락 함수만 (D-026 2)', () => {
  const invite = () =>
    inTenant(t.db, admin, (tx) =>
      tx.execute(sql`insert into app.membership (tenant_id, user_id, role, status) values (${TA}, ${NEW}, 'planner', 'invited')`),
    );
  const cleanup = () => su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);

  it('admin·owner가 invited 행을 직접 active로 바꾸면 거부', SLOW, async () => {
    await invite();
    try {
      for (const c of [admin, owner])
        await expectPgError(
          inTenant(t.db, c, (tx) => tx.execute(sql`update app.membership set status = 'active' where user_id = ${NEW}`)),
          '42501',
        );
    } finally {
      await cleanup();
    }
  });

  it('joined_at은 bz_app이 쓸 수 없다(GRANT 없음)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, owner, (tx) => tx.execute(sql`update app.membership set joined_at = now() where user_id = ${PA}`)),
      '42501',
    );
  });

  it('left→active도 거부(나간 사람을 동의 없이 되살리지 않음)', SLOW, async () => {
    await su(`update app.membership set status = 'left', left_at = now() where tenant_id = $1 and user_id = $2`, [TA, SA]);
    try {
      await expectPgError(
        inTenant(t.db, owner, (tx) => tx.execute(sql`update app.membership set status = 'active' where user_id = ${SA}`)),
        '42501',
      );
    } finally {
      await su(`update app.membership set status = 'active', left_at = null where tenant_id = $1 and user_id = $2`, [TA, SA]);
    }
  });

  it('suspended→active(정지 해제)는 admin이 할 수 있다', SLOW, async () => {
    await su(`update app.membership set status = 'suspended' where tenant_id = $1 and user_id = $2`, [TA, PA]);
    const r = await inTenant(t.db, admin, (tx) => tx.execute(sql`update app.membership set status = 'active' where user_id = ${PA}`));
    expect(affected(r)).toBe(1);
  });
});

describe('app.accept_invitation (D-026 2, TASK-015 done_when의 DB 쪽)', () => {
  // 0019 invitation_one_pending: 같은 조직·이메일의 수락 전 초대는 1개라, API(createInvitation)처럼 이전 대기 초대를 지우고 넣는다
  const addInvite = async (hash: string, email: string, opts: { expires?: string; tenant?: string } = {}) => {
    await su(`delete from app.invitation where tenant_id = $1 and email = $2 and accepted_at is null`, [opts.tenant ?? TA, email]);
    return su(
      `insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
       values ($1, $2, 'assistant', decode($3, 'hex'), now() + $4::interval, $5)`,
      [opts.tenant ?? TA, email, hash, opts.expires ?? '1 day', opts.tenant === TB ? OB : AA],
    );
  };
  const accept = (user: string, hash: string) =>
    asUser(t.db, user, (tx) => tx.execute<{ tenant_id: string }>(sql`select * from app.accept_invitation(decode(${hash}, 'hex'))`));
  // 실패해도 다음 테스트가 오염되지 않게 NEW의 A 멤버십은 매번 지운다
  afterEach(() => su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]));

  it('초대 email 본인이 수락 → active·joined_at·accepted_at 기록, 끝나면 테넌트 컨텍스트 없음', SLOW, async () => {
    await addInvite('a1', 'new@x.com');
    const r = await asUser(t.db, NEW, async (tx) => {
      const out = await tx.execute<{ tenant_id: string }>(sql`select * from app.accept_invitation(decode('a1', 'hex'))`);
      const c = await tx.execute<{ t: string; r: string; h: string }>(
        sql`select current_setting('app.tenant_id', true) t, current_setting('app.role', true) r,
                   current_setting('app.invite_token_hash', true) h`,
      );
      return { out: out.rows[0], c: c.rows[0] };
    });
    expect(r).toEqual({ out: { tenant_id: TA, membership_id: expect.any(String) }, c: { t: '', r: '', h: '' } });
    const m = await su(
      `select m.role, m.status, m.joined_at is not null j, m.invited_by, i.accepted_at is not null a
         from app.membership m join app.invitation i on i.tenant_id = m.tenant_id and i.token_hash = decode($3, 'hex')
        where m.tenant_id = $1 and m.user_id = $2`,
      [TA, NEW, 'a1'],
    );
    expect(m.rows).toEqual([{ role: 'assistant', status: 'active', j: true, invited_by: AA, a: true }]);
    await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);
  });

  it('admin이 미리 넣은 invited 행이 있으면 그 행을 활성화한다', SLOW, async () => {
    const pre = await inTenant(t.db, admin, (tx) =>
      tx.execute<{ id: string }>(sql`insert into app.membership (tenant_id, user_id, role, status, invited_by) values (${TA}, ${NEW}, 'planner', 'invited', ${AA}) returning id`),
    );
    await addInvite('a2', 'NEW@x.com'); // citext: 대소문자 무시
    await accept(NEW, 'a2');
    const m = await su(`select id, role, status from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);
    // 초대장의 역할을 따르고, 새 행으로 바꾸지 않고 그 행을 활성화한다(같은 id)
    expect(m.rows).toEqual([{ id: pre.rows[0]!.id, role: 'assistant', status: 'active' }]);
    await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);
  });

  it.each([
    ['다른 사용자(email 불일치)', 'b1', 'new@x.com', OB, {}],
    ['만료된 초대', 'b2', 'new@x.com', NEW, { expires: '-1 minute' }],
    ['모르는 토큰', 'b3', null, NEW, {}],
    ['이미 활성 구성원', 'b4', 'pa@x.com', PA, {}],
  ] as const)('%s → 거부, 아무것도 바뀌지 않음', SLOW, async (_n, hash, email, user, opts) => {
    if (email) await addInvite(hash, email, opts);
    const before = await su(`select count(*)::int c from app.membership where status = 'active'`);
    await expectPgError(accept(user, hash), 'P0001');
    const after = await su(`select count(*)::int c from app.membership where status = 'active'`);
    expect(after.rows).toEqual(before.rows);
  });

  it('이미 수락한 초대는 다시 쓸 수 없다', SLOW, async () => {
    await addInvite('c1', 'new@x.com');
    await accept(NEW, 'c1');
    await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);
    await expectPgError(accept(NEW, 'c1'), 'P0001');
  });

  it('활성 아닌 테넌트로의 초대는 거부', SLOW, async () => {
    await addInvite('c2', 'new@x.com', { tenant: TB });
    await su(`update app.tenant set status = 'suspended' where id = $1`, [TB]);
    try {
      await expectPgError(accept(NEW, 'c2'), 'P0001');
    } finally {
      await su(`update app.tenant set status = 'active' where id = $1`, [TB]);
    }
  });

  it('로그인 전(user 컨텍스트 없음)·테넌트 컨텍스트 안에서는 거부', SLOW, async () => {
    await addInvite('c3', 'new@x.com');
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.accept_invitation(decode('c3', 'hex'))`)), 'P0001');
    await expectPgError(
      inTenant(t.db, ctx(TA, NEW, 'planner'), (tx) => tx.execute(sql`select app.accept_invitation(decode('c3', 'hex'))`)),
      'P0001',
    );
  });

  it('bz_jobs·bz_operator는 실행 권한 없음', SLOW, async () => {
    for (const r of ['bz_jobs', 'bz_operator'] as const)
      await expectPgError(asRole(t.db, r, (tx) => tx.execute(sql`select app.accept_invitation(decode('00', 'hex'))`)), '42501');
  });

  it('bz_app은 수락 함수 없이 초대 토큰 행을 찾을 수 없다(토큰 조회 정책은 bz_owner 전용)', SLOW, async () => {
    const r = await asUser(t.db, NEW, (tx) => tx.execute(sql`select id from app.invitation`));
    expect(n(r)).toBe(0);
  });
});

describe('B3: 기능 플래그 쓰기 = 운영자·시드만 (D-027)', () => {
  it.each([
    ['INSERT', sql`insert into app.tenant_feature_flag (tenant_id, key, enabled) values (${TA}, 'beta', false)`],
    ['UPDATE', sql`update app.tenant_feature_flag set enabled = true where key = 'demo'`],
    ['DELETE', sql`delete from app.tenant_feature_flag where key = 'demo'`],
  ])('owner·admin의 %s → 42501', SLOW, async (_n, q) => {
    for (const c of [owner, admin]) await expectPgError(inTenant(t.db, c, (tx) => tx.execute(q)), '42501');
  });

  it('읽기는 그대로(feature_enabled)', SLOW, async () => {
    const r = await inTenant(t.db, admin, (tx) => tx.execute<{ d: boolean }>(sql`select app.feature_enabled(${TA}, 'demo') d`));
    expect(r.rows[0]).toEqual({ d: true });
  });
});

describe('역할 변경 규칙 (D-030)', () => {
  const setRole = (c: ReturnType<typeof ctx>, user: string, role: string) =>
    inTenant(t.db, c, (tx) => tx.execute(sql`update app.membership set role = ${role}::app.tenant_role where user_id = ${user}`));
  const restore = (user: string, role: string) =>
    su(`update app.membership set role = $1::app.tenant_role where tenant_id = $2 and user_id = $3`, [role, TA, user]);

  it('admin은 planner↔assistant를 바꿀 수 있다', SLOW, async () => {
    expect(affected(await setRole(admin, PA, 'assistant'))).toBe(1);
    await restore(PA, 'planner');
  });

  it('admin은 planner를 admin으로 올릴 수 없다', SLOW, async () => {
    await expectPgError(setRole(admin, PA, 'admin'), '42501');
  });

  it('admin은 다른 admin 행을 바꿀 수 없다', SLOW, async () => {
    await su(`insert into app.membership (tenant_id, user_id, role, status, joined_at) values ($1, $2, 'admin', 'active', now())`, [TA, NEW]);
    try {
      await expectPgError(setRole(admin, NEW, 'planner'), '42501');
      await expectPgError(
        inTenant(t.db, admin, (tx) => tx.execute(sql`update app.membership set status = 'suspended' where user_id = ${NEW}`)),
        '42501',
      );
    } finally {
      await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);
    }
  });

  it('owner는 admin을 planner로 바꿀 수 있다', SLOW, async () => {
    expect(affected(await setRole(owner, AA, 'planner'))).toBe(1);
    await restore(AA, 'admin');
  });

  it('자기 역할은 바꿀 수 없다(admin→planner)', SLOW, async () => {
    await expectPgError(setRole(admin, AA, 'planner'), '42501');
  });

  it('owner 부여·회수는 소유권 이전 함수로만(owner도 직접 못 함)', SLOW, async () => {
    await expectPgError(setRole(owner, AA, 'owner'), '42501');
    await expectPgError(setRole(owner, OA, 'admin'), '42501');
  });

  it('마지막 활성 owner는 이탈·정지할 수 없다', SLOW, async () => {
    for (const s of ['left', 'suspended'])
      await expectPgError(
        inTenant(t.db, owner, (tx) => tx.execute(sql`update app.membership set status = ${s} where user_id = ${OA}`)),
        '42501',
      );
  });

  it('추가(초대): admin은 planner·assistant만, owner는 admin도, owner 역할은 아무도', SLOW, async () => {
    const add = (c: ReturnType<typeof ctx>, role: string) =>
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`insert into app.membership (tenant_id, user_id, role, status) values (${TA}, ${NEW}, ${role}::app.tenant_role, 'invited')`),
      );
    await expectPgError(add(admin, 'admin'), '42501');
    await expectPgError(add(owner, 'owner'), '42501');
    await add(owner, 'admin');
    await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TA, NEW]);
  });

  it('초대장: admin은 planner·assistant만, owner는 admin도', SLOW, async () => {
    const inv = (c: ReturnType<typeof ctx>, by: string, role: string, h: string) =>
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
                       values (${TA}, ${`z-${h}@x.com`}, ${role}::app.tenant_role, decode(${h}, 'hex'), now() + interval '1 day', ${by})`),
      );
    await expectPgError(inv(admin, AA, 'admin', 'd1'), '42501');
    await inv(owner, OA, 'admin', 'd2');
    await inv(admin, AA, 'assistant', 'd3');
  });
});

describe('대리 접속 승인 (D-030)', () => {
  const grant = (c: ReturnType<typeof ctx>, by: string, hours: number, staff = STAFF) =>
    inTenant(t.db, c, (tx) =>
      tx.execute(sql`insert into app.support_access_grant (tenant_id, staff_user_id, approved_by, reason, starts_at, expires_at)
                     values (${TA}, ${staff}, ${by}, 'r', now(), now() + make_interval(hours => ${hours}))`),
    );

  it('admin 승인 24시간 이내 → 허용', SLOW, async () => {
    await grant(admin, AA, 24);
  });

  it('24시간 초과 → 23514', SLOW, async () => {
    await expectPgError(grant(admin, AA, 25), '23514');
  });

  it('자기 승인(approved_by = staff_user_id) → 23514', SLOW, async () => {
    await expectPgError(
      su(`insert into app.support_access_grant (tenant_id, staff_user_id, approved_by, reason, starts_at, expires_at)
          values ($1, $2, $2, 'r', now(), now() + interval '1 hour')`, [TA, STAFF]),
      '23514',
    );
  });

  it('컨텍스트 role이 admin이어도 실제 멤버십이 planner면 거부', SLOW, async () => {
    await expectPgError(grant(ctx(TA, PA, 'admin'), PA, 1), '42501');
  });
});

describe('T1: invited·left 멤버십으로는 세션 테넌트 전환 불가', () => {
  it.each(['invited', 'left', 'suspended'])('%s → 42501', SLOW, async (status) => {
    await su(`insert into app.membership (tenant_id, user_id, role, status) values ($1, $2, 'planner', $3)`, [TB, PA, status]);
    try {
      await expectPgError(
        asUser(t.db, PA, (tx) => tx.execute(sql`update app.auth_session set active_tenant_id = ${TB}`)),
        '42501',
      );
    } finally {
      await su(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TB, PA]);
    }
  });
});
