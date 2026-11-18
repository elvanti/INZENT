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
    await t.pg.exec(`create table app.bad (id int, tenant_id uuid not null); alter table app.bad enable row level security;`);
    expect(await invariantViolations(t.pg)).toEqual(['tenant table without ENABLE+FORCE RLS: app.bad']);
  });

  it('대조: bz_app에 암호문 컬럼 SELECT를 준 테이블을 잡는다(열·테이블 단위 둘 다)', SLOW, async () => {
    await t.pg.exec(`
      create table app.leak1 (id int, secret_enc app.enc_blob); grant select (id, secret_enc) on app.leak1 to bz_app;
      create table app.leak2 (id int, secret_enc app.enc_blob); grant select on app.leak2 to bz_app;
      create table app.fine  (id int, secret_enc app.enc_blob); grant select (id) on app.fine to bz_app;
      grant insert (secret_enc) on app.fine to bz_app;`);
    expect(await invariantViolations(t.pg)).toEqual([
      'bz_app can SELECT ciphertext column: app.leak1.secret_enc',
      'bz_app can SELECT ciphertext column: app.leak2.secret_enc',
    ]);
  });

  it('대조: enc_blob 타입이 아니어도 _enc 이름·enc_blob 배열 컬럼 SELECT를 잡는다', SLOW, async () => {
    await t.pg.exec(`
      create table app.k1 (id int, secret_kms_enc bytea); grant select on app.k1 to bz_app;
      create table app.k2 (id int, blobs app.enc_blob[]); grant select on app.k2 to bz_app;`);
    expect(await invariantViolations(t.pg)).toEqual([
      'bz_app can SELECT ciphertext column: app.k1.secret_kms_enc',
      'bz_app can SELECT ciphertext column: app.k2.blobs',
    ]);
  });

  it('대조: 앱 역할이 다른 역할의 구성원이면 잡는다(역할 분리)', SLOW, async () => {
    await t.pg.exec(`grant bz_crypto to bz_app`);
    try {
      expect(await invariantViolations(t.pg)).toEqual(['role membership: bz_app member of bz_crypto']);
    } finally {
      await t.pg.exec(`revoke bz_crypto from bz_app`);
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
