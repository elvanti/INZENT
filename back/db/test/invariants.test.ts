import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { freshDb, SLOW, type TestDb } from './harness';
import { invariantViolations } from './invariants';

let t: TestDb;
beforeEach(async () => {
  t = await freshDb();
}, 60_000);
afterEach(async () => {
  await t.pg.close();
});

describe('보안 불변식', () => {
  it('새 DB(M0·M1)는 위반 없음', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('대조: FORCE 없는 테넌트 테이블을 잡는다', SLOW, async () => {
    await t.pg.exec(`create table app.bad (id int, tenant_id uuid not null); alter table app.bad enable row level security;
                     alter table app.bad owner to bz_owner;`);
    expect(await invariantViolations(t.pg)).toEqual(['tenant table without ENABLE+FORCE RLS: app.bad']);
  });

  it('대조: bz_app에 암호문 컬럼 SELECT를 준 테이블을 잡는다(열·테이블 단위 둘 다)', SLOW, async () => {
    await t.pg.exec(`
      create table app.leak1 (id int, secret_enc app.enc_blob); grant select (id, secret_enc) on app.leak1 to bz_app;
      create table app.leak2 (id int, secret_enc app.enc_blob); grant select on app.leak2 to bz_app;
      create table app.fine  (id int, secret_enc app.enc_blob); grant select (id) on app.fine to bz_app;
      grant insert (secret_enc) on app.fine to bz_app;
      alter table app.leak1 enable row level security; alter table app.leak1 force row level security; alter table app.leak1 owner to bz_owner;
      alter table app.leak2 enable row level security; alter table app.leak2 force row level security; alter table app.leak2 owner to bz_owner;
      alter table app.fine enable row level security; alter table app.fine force row level security; alter table app.fine owner to bz_owner;`);
    expect(await invariantViolations(t.pg)).toEqual([
      'bz_app can SELECT ciphertext column: app.leak1.secret_enc',
      'bz_app can SELECT ciphertext column: app.leak2.secret_enc',
    ]);
  });

  it('대조: enc_blob 타입이 아니어도 _enc 이름·enc_blob 배열 컬럼 SELECT를 잡는다', SLOW, async () => {
    await t.pg.exec(`
      create table app.k1 (id int, secret_kms_enc bytea); grant select on app.k1 to bz_app;
      create table app.k2 (id int, blobs app.enc_blob[]); grant select on app.k2 to bz_app;
      alter table app.k1 enable row level security; alter table app.k1 force row level security; alter table app.k1 owner to bz_owner;
      alter table app.k2 enable row level security; alter table app.k2 force row level security; alter table app.k2 owner to bz_owner;`);
    expect(await invariantViolations(t.pg)).toEqual([
      'bz_app can SELECT ciphertext column: app.k1.secret_kms_enc',
      'bz_app can SELECT ciphertext column: app.k2.blobs',
    ]);
  });

  it('대조: 앱 역할이 다른 역할의 구성원이면 잡는다(역할 분리)', SLOW, async () => {
    await t.pg.exec(`grant bz_crypto to bz_app`);
    try {
      // 구성원이 되면 bz_crypto의 암호문 열람(M3 customer 등)도 물려받으므로 그 위반도 함께 잡힌다
      const v = await invariantViolations(t.pg);
      expect(v).toContain('role membership: bz_app member of bz_crypto');
      expect(v).toContain('bz_app can SELECT ciphertext column: app.customer.rrn_enc');
      expect(v.filter((x) => !x.startsWith('bz_app can SELECT ciphertext column:'))).toEqual([
        'role membership: bz_app member of bz_crypto',
      ]);
    } finally {
      await t.pg.exec(`revoke bz_crypto from bz_app`);
    }
  });

  // 승인된 예외(bz_migrator ∈ bz_owner, D-029·R44). 역할은 클러스터 전역이라(실 PG 모드) 있던 상태를 기록해 두고 되돌린다.
  async function withMigrator(setup: string, check: (v: string[]) => void) {
    const had = (await t.pg.query<{ n: number }>(`select count(*)::int n from pg_roles where rolname = 'bz_migrator'`)).rows[0]!.n > 0;
    if (!had) await t.pg.exec(`create role bz_migrator login nosuperuser nobypassrls nocreaterole nocreatedb`);
    const before = (
      await t.pg.query<{ attrs: string; groups: string[] }>(
        `select concat_ws(' ', case when rolcanlogin then 'login' else 'nologin' end,
                case when rolcreaterole then 'createrole' else 'nocreaterole' end,
                case when rolcreatedb then 'createdb' else 'nocreatedb' end,
                case when rolreplication then 'replication' else 'noreplication' end) attrs,
                array(select g.rolname || case when a.admin_option then ' with admin option' else '' end
                        from pg_auth_members a join pg_roles g on g.oid = a.roleid where a.member = r.oid)::text[] groups
           from pg_roles r where rolname = 'bz_migrator'`,
      )
    ).rows[0]!;
    try {
      await t.pg.exec(setup);
      check(await invariantViolations(t.pg));
    } finally {
      if (!had) {
        await t.pg.exec(`drop owned by bz_migrator; drop role bz_migrator`);
      } else {
        await t.pg.exec(`alter role bz_migrator ${before.attrs}`);
        // 소속을 전부 걷고 기록한 그대로(ADMIN OPTION 포함) 다시 준다 — 이름만 비교하면 바뀐 ADMIN OPTION 이 남는다
        const now = (
          await t.pg.query<{ g: string }>(
            `select g.rolname g from pg_auth_members a join pg_roles g on g.oid = a.roleid join pg_roles u on u.oid = a.member where u.rolname = 'bz_migrator'`,
          )
        ).rows.map((r) => r.g);
        for (const g of now) await t.pg.exec(`revoke ${g} from bz_migrator`);
        for (const g of before.groups) {
          const [name, admin] = g.split(' with admin option');
          await t.pg.exec(`grant ${name} to bz_migrator${admin === undefined ? '' : ' with admin option'}`);
        }
      }
    }
  }
  it('예외: 무특권 bz_migrator 가 bz_owner 의 구성원인 것은 위반이 아니다(README 방식 A, LOGIN·NOLOGIN 둘 다)', SLOW, async () => {
    await withMigrator(`grant bz_owner to bz_migrator`, (v) => expect(v).toEqual([]));
    // 배포가 아닐 때 NOLOGIN 으로 잠근 상태도 허용한다(R44-inv M1)
    await withMigrator(`grant bz_owner to bz_migrator; alter role bz_migrator nologin`, (v) => expect(v).toEqual([]));
  });
  it('대조: 예외 조건을 어긴 bz_migrator 는 잡는다(CREATEROLE·CREATEDB·REPLICATION·ADMIN OPTION)', SLOW, async () => {
    for (const attr of ['createrole', 'createdb', 'replication'])
      await withMigrator(`grant bz_owner to bz_migrator; alter role bz_migrator ${attr}`, (v) => {
        expect(v).toContain('role membership: bz_migrator member of bz_owner');
        expect(v).toContain('privileged role: bz_migrator');
      });
    await withMigrator(`grant bz_owner to bz_migrator with admin option`, (v) =>
      expect(v).toEqual(['role membership: bz_migrator member of bz_owner']),
    );
  });
  it('대조: bz_migrator 가 bz_owner 말고 다른 역할(bz_app·bz_crypto)의 구성원이면 잡는다', SLOW, async () => {
    await withMigrator(`grant bz_owner to bz_migrator; grant bz_app to bz_migrator`, (v) =>
      expect(v).toEqual(['role membership: bz_migrator member of bz_app']),
    );
    await withMigrator(`grant bz_crypto to bz_migrator`, (v) =>
      expect(v).toEqual(['role membership: bz_migrator member of bz_crypto']),
    );
  });

  it('대조(L1): bz_ 접두사 없는 역할이 bz_* 그룹의 구성원이어도 잡는다. pg_* 기본 그룹은 대상 아님', SLOW, async () => {
    const had = (await t.pg.query<{ n: number }>(`select count(*)::int n from pg_roles where rolname = 'zz_inv_evil'`)).rows[0]!.n > 0;
    if (!had) await t.pg.exec(`create role zz_inv_evil login nosuperuser nobypassrls nocreaterole nocreatedb`);
    try {
      await t.pg.exec(`grant pg_monitor to zz_inv_evil`);
      expect(await invariantViolations(t.pg)).toEqual([]);
      await t.pg.exec(`grant bz_owner to zz_inv_evil; grant bz_crypto to zz_inv_evil`);
      expect(await invariantViolations(t.pg)).toEqual(['role membership: zz_inv_evil member of bz_crypto', 'role membership: zz_inv_evil member of bz_owner']);
    } finally {
      if (!had) await t.pg.exec(`drop owned by zz_inv_evil; drop role zz_inv_evil`);
    }
  });

  it('대조: tenant_id가 없어도 app 스키마 테이블에 RLS가 없으면 잡는다', SLOW, async () => {
    await t.pg.exec(`create table app.loose (id int); alter table app.loose owner to bz_owner;`);
    expect(await invariantViolations(t.pg)).toEqual(['app table without ENABLE+FORCE RLS: app.loose']);
  });

  it('대조: 소유자가 bz_owner가 아닌 객체를 잡는다', SLOW, async () => {
    await t.pg.exec(`create table app.orphan (id int); alter table app.orphan enable row level security;
                     alter table app.orphan force row level security;`);
    expect(await invariantViolations(t.pg)).toEqual(['object not owned by bz_owner: app.orphan']);
  });

  it('I1: 마이그레이션 뒤에 만든 함수도 PUBLIC EXECUTE가 없다(전역 기본 권한)', SLOW, async () => {
    await t.pg.exec(`create function app.zz_later() returns int language sql as 'select 1'; alter function app.zz_later() owner to bz_owner;`);
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('대조: PUBLIC EXECUTE가 있는 함수를 잡는다', SLOW, async () => {
    await t.pg.exec(`create function app.zz_open() returns int language sql as 'select 1'; alter function app.zz_open() owner to bz_owner;
                     grant execute on function app.zz_open() to public;`);
    expect(await invariantViolations(t.pg)).toEqual(['function executable by PUBLIC: app.zz_open()']);
  });

  it('T2 대조: search_path를 고정하지 않은 SECURITY DEFINER 함수를 잡는다', SLOW, async () => {
    await t.pg.exec(`create function app.zz_definer() returns int language sql security definer as 'select 1';
                     alter function app.zz_definer() owner to bz_owner;
                     create function app.zz_definer_ok() returns int language sql security definer
                       set search_path = pg_catalog, pg_temp as 'select 1';
                     alter function app.zz_definer_ok() owner to bz_owner;
                     create function app.zz_definer_user() returns int language sql security definer
                       set search_path = "$user", public as 'select 1';
                     alter function app.zz_definer_user() owner to bz_owner;`);
    // 고정했어도 호출자에 따라 풀리는 경로($user·public)는 고정이 아니다
    expect(await invariantViolations(t.pg)).toEqual([
      'SECURITY DEFINER function without fixed search_path: app.zz_definer()',
      'SECURITY DEFINER function without fixed search_path: app.zz_definer_user()',
    ]);
  });

  it('대조: bz_app 이 테넌트 DEK 래핑본(data_key.wrapped_kek)을 읽게 되면 잡는다(0030)', SLOW, async () => {
    await t.pg.exec(`grant select (wrapped_kek) on app.data_key to bz_app`);
    try {
      expect(await invariantViolations(t.pg)).toEqual(['bz_app can SELECT ciphertext column: app.data_key.wrapped_kek']);
    } finally {
      await t.pg.exec(`revoke select (wrapped_kek) on app.data_key from bz_app`);
    }
  });

  it('대조: REPLICATION 이 붙은 앱 역할을 잡는다(L2)', SLOW, async () => {
    await t.pg.exec(`alter role bz_app replication`);
    try {
      expect(await invariantViolations(t.pg)).toEqual(['privileged role: bz_app']);
    } finally {
      await t.pg.exec(`alter role bz_app noreplication`);
    }
  });
  it('대조: BYPASSRLS가 붙은 앱 역할을 잡는다', SLOW, async () => {
    await t.pg.exec(`alter role bz_jobs bypassrls`);
    try {
      expect(await invariantViolations(t.pg)).toEqual(['privileged role: bz_jobs']);
    } finally {
      await t.pg.exec(`alter role bz_jobs nobypassrls`);
    }
  });
});
