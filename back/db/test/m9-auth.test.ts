import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser } from './fixtures-m2';

// TASK-015 DB 부분(0010). 함수는 모두 앱 역할(bz_app)로 부른다 — 운영 API와 같은 권한.
let t: TestDb;
let U: string; // 가입한 사용자
const ARGON = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA';
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'arn:test', 'active')`);
  U = await asRole(t.db, 'bz_app', async (tx) => {
    const r = await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo('me@x.com', ${ARGON}, '나')`);
    return r.rows[0]!.user_id;
  });
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const tok = () => randomBytes(32);
const h = (b: Uint8Array) => createHash('sha256').update(b).digest();
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
const me = <T>(fn: Parameters<typeof asUser<T>>[2]) => asUser<T>(t.db, U, fn);

const createSession = (refreshHash: Uint8Array, mfa: string | null = null, user = U) =>
  app(async (tx) => {
    const r = await tx.execute<{ session_id: string }>(
      sql`select session_id from app.auth_session_create(${user}, ${refreshHash}::bytea, ${mfa}, '203.0.113.9', 'ua')`,
    );
    return r.rows[0]!.session_id;
  });
type Rot = { outcome: string; session_id: string; user_id: string };
const rotate = (oldHash: Uint8Array, newHash: Uint8Array) =>
  app(async (tx) => (await tx.execute<Rot>(sql`select outcome, session_id, user_id from app.auth_refresh_rotate(${oldHash}::bytea, ${newHash}::bytea)`)).rows[0]!);
const sessionRow = async (id: string) =>
  (await t.pg.query<{ revoked_at: string | null; revoke_reason: string | null }>(`select revoked_at::text, revoke_reason from app.auth_session where id = $1`, [id])).rows[0]!;

describe('로그인 조회', () => {
  it('email 대소문자 무시, 비밀번호 해시는 함수로만(bz_app 직접 SELECT 불가)', SLOW, async () => {
    const r = await app((tx) => tx.execute<{ user_id: string; password_hash: string; totp_enabled: boolean }>(sql`select * from app.auth_login_lookup('ME@X.com')`));
    expect(r.rows).toEqual([{ user_id: U, password_hash: ARGON, totp_enabled: false, email_approval_locked: false, account_stamp: expect.any(String) }]);
    expect((await app((tx) => tx.execute(sql`select * from app.auth_login_lookup('nobody@x.com')`))).rows).toEqual([]);
    await expectPgError(me((tx) => tx.execute(sql`select password_hash from app.app_user`)), '42501');
  });

  it('로그인 함수는 테넌트·사용자 컨텍스트 안에서는 거부', SLOW, async () => {
    await expectPgError(me((tx) => tx.execute(sql`select * from app.auth_login_lookup('me@x.com')`)), 'P0001');
  });
});

describe('refresh 회전 (1회용·재사용 탐지)', () => {
  it('회전하면 새 토큰만 살아 있다', SLOW, async () => {
    const r0 = tok();
    const sid = await createSession(h(r0));
    const r1 = tok();
    expect(await rotate(h(r0), h(r1))).toMatchObject({ outcome: 'rotated', session_id: sid, user_id: U });
    const r2 = tok();
    expect((await rotate(h(r1), h(r2))).outcome).toBe('rotated');
  });

  it('방금(10초 안) 쓴 토큰을 다시 내면 superseded — 세션은 유지(동시 탭 경합)', SLOW, async () => {
    const r0 = tok();
    const sid = await createSession(h(r0));
    await rotate(h(r0), h(tok()));
    expect((await rotate(h(r0), h(tok()))).outcome).toBe('superseded');
    expect((await sessionRow(sid)).revoked_at).toBeNull();
  });

  it('오래전에 쓴 토큰 재제시 = 탈취 의심 → 세션(계열) 전체 폐기, 최신 토큰도 못 씀', SLOW, async () => {
    const r0 = tok();
    const sid = await createSession(h(r0));
    const r1 = tok();
    await rotate(h(r0), h(r1));
    await t.pg.query(`update app.refresh_token set used_at = now() - interval '1 minute' where session_id = $1 and used_at is not null`, [sid]);
    expect((await rotate(h(r0), h(tok()))).outcome).toBe('reuse_detected');
    expect(await sessionRow(sid)).toMatchObject({ revoke_reason: 'refresh_reuse' });
    await expectPgError(rotate(h(r1), h(tok())), 'P0001');
  });

  it('모르는 토큰·만료 토큰·로그아웃된 세션은 거부', SLOW, async () => {
    await expectPgError(rotate(h(tok()), h(tok())), 'P0001');
    const r0 = tok();
    const sid = await createSession(h(r0));
    await t.pg.query(`update app.refresh_token set expires_at = now() - interval '1 second' where session_id = $1`, [sid]);
    await expectPgError(rotate(h(r0), h(tok())), 'P0001');
    const r1 = tok();
    const sid2 = await createSession(h(r1));
    expect((await app((tx) => tx.execute<{ ok: boolean }>(sql`select app.auth_logout(${h(r1)}::bytea) ok`))).rows[0]!.ok).toBe(true);
    expect(await sessionRow(sid2)).toMatchObject({ revoke_reason: 'logout' });
    await expectPgError(rotate(h(r1), h(tok())), 'P0001');
  });

  it('앱은 refresh_token 테이블을 직접 못 본다', SLOW, async () => {
    await expectPgError(me((tx) => tx.execute(sql`select * from app.refresh_token`)), '42501');
  });
});

describe('비밀번호 재설정 (1회·30분, 성공 시 모든 세션 폐기)', () => {
  const request = (email: string, th: Uint8Array) =>
    app(async (tx) => (await tx.execute<{ ok: boolean }>(sql`select app.password_reset_request(${email}, ${th}::bytea, null) ok`)).rows[0]!.ok);
  const consume = (th: Uint8Array, hash = '$argon2id$v=19$new') =>
    app(async (tx) => (await tx.execute<{ u: string }>(sql`select app.password_reset_consume(${th}::bytea, ${hash}) u`)).rows[0]!.u);

  it('없는 email은 false(토큰 없음), 있는 email은 1회만 쓸 수 있고 세션이 폐기된다', SLOW, async () => {
    expect(await request('nobody@x.com', h(tok()))).toBe(false);
    const sid = await createSession(h(tok()));
    const r = tok();
    expect(await request('me@x.com', h(r))).toBe(true);
    await expectPgError(consume(h(r), 'plain-password'), 'P0001'); // argon2id 해시만
    expect(await consume(h(r))).toBe(U);
    expect(await sessionRow(sid)).toMatchObject({ revoke_reason: 'password_reset' });
    await expectPgError(consume(h(r)), 'P0001');
  });

  it('새 요청은 이전 링크를 무효로, 만료 토큰은 거부', SLOW, async () => {
    const a = tok();
    const b = tok();
    await request('me@x.com', h(a));
    await request('me@x.com', h(b));
    await expectPgError(consume(h(a)), 'P0001');
    await t.pg.query(`update app.password_reset_token set expires_at = now() - interval '1 second' where used_at is null`);
    await expectPgError(consume(h(b)), 'P0001');
  });
});

describe('TOTP·백업 코드', () => {
  const codes = () => Array.from({ length: 10 }, () => h(tok()));
  const material = () =>
    me(async (tx) => (await tx.execute<{ confirmed: boolean; last_used_step: number | null }>(sql`select confirmed, last_used_step from app.totp_material()`)).rows);
  const accept = (step: number, confirm: boolean, hashes: Uint8Array[] = []) =>
    me((tx) =>
      tx.execute(sql`select app.totp_accept(${step}, ${confirm}, ${sql.raw(`array[${hashes.map((x) => `'\\x${Buffer.from(x).toString('hex')}'::bytea`).join(',')}]::bytea[]`)})`),
    );
  let recovery: Uint8Array[];

  it('등록 시작 → 확정(백업 코드 10개) 전에는 로그인에 MFA가 필요 없고, 확정 후에는 필요', SLOW, async () => {
    await me((tx) => tx.execute(sql`select app.totp_begin('\\x00112233'::bytea, 1::smallint)`));
    expect(await material()).toEqual([{ confirmed: false, last_used_step: null }]);
    await createSession(h(tok())); // 미확정이라 MFA 없이 가능
    await expectPgError(accept(1000, true, codes().slice(0, 3)), 'P0001'); // 백업 코드 10개 필요
    recovery = codes();
    await accept(1000, true, recovery);
    expect(await material()).toEqual([{ confirmed: true, last_used_step: 1000 }]);
    await expectPgError(createSession(h(tok())), 'P0001'); // MFA 없이 세션 불가
    await createSession(h(tok()), 'totp');
    await expectPgError(me((tx) => tx.execute(sql`select app.totp_begin('\\x00'::bytea, 1::smallint)`)), 'P0001'); // 켠 상태에서 재등록 불가
  });

  it('같은·이전 시간 스텝 재사용 거부(replay), 다음 스텝은 허용', SLOW, async () => {
    await expectPgError(accept(1000, false), 'P0001');
    await expectPgError(accept(999, false), 'P0001');
    await accept(1001, false);
  });

  it('5번 틀리면 잠금(재료 조회가 P0002), 잠긴 동안은 맞는 코드도 거부', SLOW, async () => {
    for (let i = 0; i < 5; i++) await me((tx) => tx.execute(sql`select app.totp_reject()`));
    await expectPgError(material(), 'P0002');
    await expectPgError(accept(1002, false), 'P0001');
    await t.pg.query(`update app.user_totp set locked_until = now() - interval '1 second'`);
    await accept(1002, false);
    expect((await t.pg.query<{ n: number }>(`select failed_count n from app.user_totp`)).rows[0]!.n).toBe(0);
  });

  it('백업 코드는 1번만, 모르는 코드는 false', SLOW, async () => {
    const use = (x: Uint8Array) => me(async (tx) => (await tx.execute<{ ok: boolean }>(sql`select app.mfa_recovery_code_use(${x}::bytea) ok`)).rows[0]!.ok);
    expect(await use(recovery[0]!)).toBe(true);
    expect(await use(recovery[0]!)).toBe(false);
    expect(await use(h(tok()))).toBe(false);
    await expectPgError(me((tx) => tx.execute(sql`select code_hash from app.mfa_recovery_code`)), '42501');
  });

  it('step-up: 본인 살아 있는 세션의 mfa 시각만 갱신', SLOW, async () => {
    const sid = await createSession(h(tok()), 'totp');
    const at = await me(async (tx) => (await tx.execute<{ at: string }>(sql`select app.auth_session_mfa(${sid}, 'recovery_code')::text at`)).rows[0]!.at);
    expect(at).toBeTruthy();
    const other = await asRole(t.db, 'bz_app', async (tx) => {
      const r = await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo('other@x.com', ${ARGON}, '남')`);
      return r.rows[0]!.user_id;
    });
    await expectPgError(asUser(t.db, other, (tx) => tx.execute(sql`select app.auth_session_mfa(${sid}, 'totp')`)), 'P0001');
  });
});
