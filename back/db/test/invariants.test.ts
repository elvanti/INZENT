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
                     alter function app.zz_definer_ok() owner to bz_owner;`);
    expect(await invariantViolations(t.pg)).toEqual(['SECURITY DEFINER function without fixed search_path: app.zz_definer()']);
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
