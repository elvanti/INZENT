import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, asUser, ctx, inTenant, OA, PA, SEED_M2, SA, TA, TB, OB } from './fixtures-m2';

// 0031(SE-07 DB 부분, D-061·schema v1.3 §11-2): 세션 정책·기기 바인딩 증명(B1)·refresh 증명(S3)·기기 등록·승인·
// TOTP 관리자 초기화·일회성 코드(B2)·복구 코드 재등록. 함수는 앱 역할(bz_app)로 부른다.
let t: TestDb;
let U: string; // 가입 사용자(세션·기기 시험)
let D1: string; // U의 첫 기기
const ARGON = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA';
const tok = () => randomBytes(32);
const h = (b: Uint8Array) => createHash('sha256').update(b).digest();
const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
const SEALED = Uint8Array.from([9, 9, 9]);
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
const q = async <R>(text: string, params: unknown[] = []) => (await t.pg.query<R>(text, params)).rows;
const totpOn = (user: string) =>
  t.pg.query(
    `insert into app.user_totp (user_id, secret_kms_enc, kms_key_version, confirmed_at) values ($1, '\\x04', 1, now())
     on conflict (user_id) do update set confirmed_at = now(), disabled_at = null`,
    [user],
  );

type Admit = { session_id: string; session_expires_at: string; refresh_expires_at: string };
// PGlite 시계는 ms 단위라 연속 로그인의 created_at이 같을 수 있다 → 순서(K5 "가장 오래된") 시험을 위해 2ms 띄운다
const tick = () => new Promise((r) => setTimeout(r, 2));
const admit = async (user: string, device: string | null, refresh: Uint8Array, mfa: string | null = 'totp') =>
  (await tick(),
  app(async (tx) =>
    (
      await tx.execute<Admit>(
        sql`select session_id, session_expires_at::text, refresh_expires_at::text
              from app.auth_session_admit(${user}, ${device}, ${refresh}::bytea, ${mfa}, '203.0.113.9', 'ua')`,
      )
    ).rows[0]!,
  ));
const issueBind = (user: string, sid: string, dev: string, nonce: Uint8Array) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ challenge_id: string }>(sql`select challenge_id from app.auth_bind_challenge_issue(${sid}, ${dev}, ${h(nonce)}::bytea, ${SEALED}::bytea)`))
      .rows[0]!.challenge_id,
  );
type Bound = { ok: boolean; device_replaced: string[]; concurrent_revoked: string[] };
const bindFull = (user: string, sid: string, ch: string, nonce: Uint8Array | null, refreshNonce: Uint8Array) =>
  asUser(t.db, user, async (tx) =>
    (
      await tx.execute<Bound>(
        sql`select ok, device_replaced::text[], concurrent_revoked::text[]
              from app.auth_session_bind_proven(${sid}, ${ch}, ${nonce ? h(nonce) : null}::bytea, ${h(refreshNonce)}::bytea, ${SEALED}::bytea)`,
      )
    ).rows[0]!,
  );
const bind = async (user: string, sid: string, ch: string, nonce: Uint8Array | null, refreshNonce: Uint8Array) =>
  (await bindFull(user, sid, ch, nonce, refreshNonce)).ok;
const rotateOld = (oldR: Uint8Array) =>
  app((tx) => tx.execute(sql`select outcome from app.auth_refresh_rotate(${h(oldR)}::bytea, ${h(tok())}::bytea)`));
type Rot = { outcome: string; session_id: string };
const rotate = (oldR: Uint8Array, newR: Uint8Array, nonce: Uint8Array | null, next: Uint8Array) =>
  app(async (tx) =>
    (
      await tx.execute<Rot>(
        sql`select outcome, session_id from app.auth_refresh_rotate(${h(oldR)}::bytea, ${h(newR)}::bytea, ${nonce ? h(nonce) : null}::bytea, ${h(next)}::bytea, ${SEALED}::bytea)`,
      )
    ).rows[0]!,
  );
const session = async (id: string) =>
  (await q<{ state: string; device: string | null; reason: string | null }>(
    `select state, device_key_id::text device, revoke_reason reason from app.auth_session where id = $1`,
    [id],
  ))[0]!;
/** 바인딩까지 마친 active 세션 + 현재 refresh 원문·nonce */
async function activeSession(user: string, dev: string) {
  const r0 = tok();
  const { session_id: sid } = await admit(user, dev, h(r0));
  const n = tok();
  const rn = tok();
  expect(await bind(user, sid, await issueBind(user, sid, dev, n), n, rn)).toBe(true);
  return { sid, refresh: r0, nonce: rn };
}

beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  U = await app(async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo('se07@x.com', ${ARGON}, 'n')`)).rows[0]!.user_id);
  D1 = await asUser(t.db, U, async (tx) =>
    (await tx.execute<{ id: string }>(sql`select app.device_first_setup(${pk(1)}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'PC', true) id`)).rows[0]!.id,
  );
  for (const u of [U, PA, OA, AA]) await totpOn(u);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

describe('세션 생성 auth_session_admit (K5·7일·B1)', () => {
  it('TOTP 필수: mfa 없음·복구 코드·TOTP 미등록 사용자 거부, 컨텍스트 안에서 거부', SLOW, async () => {
    await expectPgError(admit(U, D1, h(tok()), null), 'P0001');
    await expectPgError(admit(U, D1, h(tok()), 'recovery_code'), 'P0001');
    await expectPgError(admit(SA, null, h(tok())), 'P0001');
    await expectPgError(admit(U, D1, new Uint8Array(5)), 'P0001');
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select * from app.auth_session_admit(${U}, null, ${h(tok())}::bytea, 'totp', null, null)`)), 'P0001');
  });

  it('남의 기기 id 거부. 새 세션은 pending_device·policy 2, 만료 15분·절대 상한 7일·refresh 1일, 증명 뒤 만료 = 절대 상한', SLOW, async () => {
    await expectPgError(admit(U, '00000000-0000-4000-8000-0000000000e4', h(tok())), 'P0001'); // OB 기기 DB1
    const a = await admit(U, D1, h(tok()));
    const row = async () =>
      (await q<{ state: string; pv: number; exp_min: number; abs_days: number; rt_hours: number }>(
        `select s.state, s.policy_version pv, round(extract(epoch from s.expires_at - s.created_at) / 60)::int exp_min,
                round(extract(epoch from s.absolute_expires_at - s.created_at) / 86400)::int abs_days,
                round(extract(epoch from rt.expires_at - s.created_at) / 3600)::int rt_hours
           from app.auth_session s join app.refresh_token rt on rt.session_id = s.id where s.id = $1`,
        [a.session_id],
      ))[0];
    expect(await row()).toEqual({ state: 'pending_device', pv: 2, exp_min: 15, abs_days: 7, rt_hours: 24 });
    const n = tok();
    expect(await bind(U, a.session_id, await issueBind(U, a.session_id, D1, n), n, tok())).toBe(true);
    expect(await row()).toMatchObject({ state: 'active', exp_min: 7 * 24 * 60 });
  });
});

describe('K5 = 증명 뒤 active 세션에만 (C2)', () => {
  let V: string;
  const dv: string[] = [];
  const proven = async (dev: string) => {
    const { session_id: sid } = await admit(V, dev, h(tok()));
    const n = tok();
    return { sid, r: await bindFull(V, sid, await issueBind(V, sid, dev, n), n, tok()) };
  };
  const live = async (id: string) => (await q<{ r: string | null }>(`select revoke_reason r from app.auth_session where id = $1`, [id]))[0]!.r;
  beforeAll(async () => {
    V = await app(async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo('k5@x.com', ${ARGON}, 'n')`)).rows[0]!.user_id);
    await totpOn(V);
    dv.push(
      await asUser(t.db, V, async (tx) =>
        (await tx.execute<{ id: string }>(sql`select app.device_first_setup(${pk(7)}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'x', true) id`)).rows[0]!.id,
      ),
    );
    for (const b of [8, 9]) {
      const id = await asUser(t.db, V, async (tx) =>
        (await tx.execute<{ id: string }>(sql`select app.device_register_pending(${pk(b)}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'x', true) id`)).rows[0]!.id,
      );
      await t.pg.query(`update app.device_key set status = 'active', approved_at = now() where id = $1`, [id]);
      dv.push(id);
    }
  });

  it('세 번째 기기 증명 = 가장 오래된 active concurrent_limit, 같은 기기 증명 = device_replaced', SLOW, async () => {
    const a = await proven(dv[0]!);
    const b = await proven(dv[1]!);
    expect(b.r).toEqual({ ok: true, device_replaced: [], concurrent_revoked: [] });
    const c = await proven(dv[2]!);
    expect(c.r.concurrent_revoked).toEqual([a.sid]);
    expect(await live(a.sid)).toBe('concurrent_limit');
    expect(await live(b.sid)).toBeNull();
    const b2 = await proven(dv[1]!);
    expect(b2.r.device_replaced).toEqual([b.sid]);
    expect(await live(b.sid)).toBe('device_replaced');
    expect(await live(c.sid)).toBeNull();
  });

  it('DoS 재현: 증명 안 된 pending 로그인(피해 기기 id 주장)이 active 세션을 밀어내지 않는다, pending은 2개까지', SLOW, async () => {
    const actives = (await q<{ id: string }>(`select id::text from app.auth_session where user_id = $1 and state = 'active' and revoked_at is null`, [V])).map((r) => r.id);
    expect(actives).toHaveLength(2);
    const p = [];
    for (let i = 0; i < 3; i++) p.push((await admit(V, dv[2]!, h(tok()))).session_id);
    for (const id of actives) expect(await live(id)).toBeNull();
    expect(await live(p[0]!)).toBe('concurrent_limit');
    expect(await live(p[1]!)).toBeNull();
    expect(await live(p[2]!)).toBeNull();
  });

  it('만료된 pending은 상한 계산에서 빠진다', SLOW, async () => {
    const pend = (await q<{ id: string }>(`select id::text from app.auth_session where user_id = $1 and state = 'pending_device' and revoked_at is null order by created_at`, [V])).map((r) => r.id);
    await t.pg.query(`update app.auth_session set expires_at = now() - interval '1 second' where id = $1`, [pend[0]]);
    await admit(V, null, h(tok()));
    expect(await live(pend[0]!)).toBeNull(); // 만료 = 이미 죽음, 폐기 대상 아님
    expect(await live(pend[1]!)).toBeNull(); // 살아 있는 pending 1 + 새것 1 = 2
  });
});

describe('옛 경로 우회 PoC (C1): 새 판 세션은 2인자 refresh·기기 id 바인딩 거부', () => {
  it('A: pending 세션 + 2인자 refresh 거부', SLOW, async () => {
    const r0 = tok();
    await admit(U, D1, h(r0));
    await expectPgError(rotateOld(r0), 'P0001');
  });

  it('B: 증명된 active 세션도 2인자 refresh 거부(S3 우회 차단)', SLOW, async () => {
    const s = await activeSession(U, D1);
    await expectPgError(rotateOld(s.refresh), 'P0001');
    expect(await rotate(s.refresh, tok(), s.nonce, tok())).toMatchObject({ outcome: 'rotated' });
  });

  it('D: pending 세션 + auth_session_bind_device 거부(기기 id만으로 바인딩 불가), 옛 판 세션은 그대로', SLOW, async () => {
    const { session_id: sid } = await admit(U, null, h(tok()));
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.auth_session_bind_device(${sid}, ${D1})`)), 'P0001');
    expect(await session(sid)).toMatchObject({ state: 'pending_device', device: null });
    const legacy = await app(async (tx) =>
      (await tx.execute<{ session_id: string }>(sql`select session_id from app.auth_session_create(${U}, ${h(tok())}::bytea, 'totp', null, null)`)).rows[0]!.session_id,
    );
    await asUser(t.db, U, (tx) => tx.execute(sql`select app.auth_session_bind_device(${legacy}, ${D1})`));
    expect(await session(legacy)).toMatchObject({ device: D1 });
  });
});

describe('기기 바인딩 소지 증명 (B1)', () => {
  it('challenge: 본인 pending 세션 + 본인 active 기기만, 밝힌 기기와 다르면 거부', SLOW, async () => {
    const { session_id: sid } = await admit(U, D1, h(tok()));
    await expectPgError(issueBind(PA, sid, '00000000-0000-4000-8000-0000000000e1', tok()), 'P0001'); // 남의 세션
    await expectPgError(issueBind(U, sid, '00000000-0000-4000-8000-0000000000e4', tok()), 'P0001'); // 남의 기기
    const { session_id: s0 } = await admit(U, null, h(tok()));
    expect(await issueBind(U, s0, D1, tok())).toBeTruthy(); // 기기를 밝히지 않은 세션(첫 기기 직후)은 active 기기 지정 가능
  });

  it('불일치 = false·challenge 닫힘·pending 유지, 다시 쓰면 거부. 일치 = active + 기기 연결', SLOW, async () => {
    const { session_id: sid } = await admit(U, D1, h(tok()));
    const n = tok();
    const ch = await issueBind(U, sid, D1, n);
    expect(await bind(U, sid, ch, tok(), tok())).toBe(false);
    expect(await session(sid)).toMatchObject({ state: 'pending_device', reason: null });
    await expectPgError(bind(U, sid, ch, n, tok()), 'P0001'); // 1회용
    const n2 = tok();
    const ch2 = await issueBind(U, sid, D1, n2);
    expect(await bind(U, sid, ch2, null, tok())).toBe(false); // 누락도 실패
    const n3 = tok();
    expect(await bind(U, sid, await issueBind(U, sid, D1, n3), n3, tok())).toBe(true);
    expect(await session(sid)).toMatchObject({ state: 'active', device: D1 });
    await expectPgError(issueBind(U, sid, D1, tok()), 'P0001'); // active 세션에는 bind challenge 없음
  });

  it('앱 역할은 state를 직접 바꾸거나 challenge 표를 읽을 수 없다', SLOW, async () => {
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`update app.auth_session set state = 'active'`)), '42501');
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select nonce_hash from app.auth_device_challenge`)), '42501');
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select 1 from app.totp_reset_ticket`)), '42501');
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select 1 from app.device_email_approval`)), '42501');
  });
});

describe('refresh 소지 증명 (S3)', () => {
  it('current_challenge가 봉인본을 다시 준다(본인만)', SLOW, async () => {
    const { sid } = await activeSession(U, D1);
    const cur = await asUser(t.db, U, async (tx) => (await tx.execute<{ purpose: string; sealed: unknown }>(sql`select purpose, sealed from app.auth_session_current_challenge(${sid})`)).rows);
    expect(cur).toHaveLength(1);
    expect(cur[0]!.purpose).toBe('refresh');
    expect((await asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.auth_session_current_challenge(${sid})`))).rows).toEqual([]);
  });

  it('누락 = proof_required(아무것도 안 바뀜) → 일치 = rotated → 10초 안 옛 토큰 = superseded', SLOW, async () => {
    const s = await activeSession(U, D1);
    const r1 = tok();
    expect(await rotate(s.refresh, r1, null, tok())).toMatchObject({ outcome: 'proof_required', session_id: s.sid });
    expect(await session(s.sid)).toMatchObject({ reason: null });
    const n1 = tok();
    expect(await rotate(s.refresh, r1, s.nonce, n1)).toMatchObject({ outcome: 'rotated' });
    expect(await rotate(s.refresh, tok(), s.nonce, tok())).toMatchObject({ outcome: 'superseded' });
    expect(await session(s.sid)).toMatchObject({ reason: null });
    // 다음 회전은 새 nonce로
    expect(await rotate(r1, tok(), n1, tok())).toMatchObject({ outcome: 'rotated' });
  });

  it('불일치 = pop_failed + 세션 폐기', SLOW, async () => {
    const s = await activeSession(U, D1);
    expect(await rotate(s.refresh, tok(), tok(), tok())).toMatchObject({ outcome: 'pop_failed' });
    expect(await session(s.sid)).toMatchObject({ reason: 'pop_failed' });
  });

  it('pending 세션·절대 상한 지난 세션 거부, 옛 2인자 경로는 그대로 동작', SLOW, async () => {
    const r0 = tok();
    await admit(U, D1, h(r0));
    await expectPgError(rotate(r0, tok(), tok(), tok()), 'P0001');
    const s = await activeSession(U, D1);
    await t.pg.query(`update app.auth_session set absolute_expires_at = now() - interval '1 second' where id = $1`, [s.sid]);
    await expectPgError(rotate(s.refresh, tok(), s.nonce, tok()), 'P0001');
    const legacy = tok();
    await app((tx) => tx.execute(sql`select * from app.auth_session_create(${U}, ${h(legacy)}::bytea, 'totp', null, null)`));
    const r = await app(async (tx) => (await tx.execute<Rot>(sql`select outcome from app.auth_refresh_rotate(${h(legacy)}::bytea, ${h(tok())}::bytea)`)).rows[0]!);
    expect(r.outcome).toBe('rotated');
  });
});

describe('기기 등록·승인 (K4 3대·K6 기존 기기)', () => {
  const register = (user: string, b: number) =>
    asUser(t.db, user, async (tx) =>
      (await tx.execute<{ id: string }>(sql`select app.device_register_pending(${pk(b)}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'n', true) id`)).rows[0]!.id,
    );
  const approve = (user: string, sid: string, dev: string) => asUser(t.db, user, (tx) => tx.execute(sql`select app.device_approve(${sid}, ${dev})`));

  it('pending 등록 → 기존 기기(바인딩된 세션 + TOTP 5분)가 승인, pending 세션·오래된 TOTP 거부', SLOW, async () => {
    const d2 = await register(U, 2);
    expect((await q<{ status: string }>(`select status from app.device_key where id = $1`, [d2]))[0]!.status).toBe('pending');
    const { session_id: pend } = await admit(U, D1, h(tok()));
    await expectPgError(approve(U, pend, d2), 'P0001');
    const s = await activeSession(U, D1);
    await t.pg.query(`update app.auth_session set mfa_verified_at = now() - interval '6 minutes' where id = $1`, [s.sid]);
    await expectPgError(approve(U, s.sid, d2), 'P0001');
    await t.pg.query(`update app.auth_session set mfa_verified_at = now() where id = $1`, [s.sid]);
    await t.pg.query(`update app.app_user set email_approval_locked = true where id = $1`, [U]);
    await approve(U, s.sid, d2);
    expect((await q(`select status, approved_by_device_id::text by from app.device_key where id = $1`, [d2]))[0]).toEqual({ status: 'active', by: D1 });
    expect((await q<{ l: boolean }>(`select email_approval_locked l from app.app_user where id = $1`, [U]))[0]!.l).toBe(false);
    await expectPgError(approve(U, s.sid, d2), 'P0001'); // 이미 active
  });

  it('active 3대면 등록 거부, 잘못된 공개키 거부, 첫 기기 전이면 거부', SLOW, async () => {
    const s = await activeSession(U, D1);
    await approve(U, s.sid, await register(U, 3)); // D1, d2, d3 = 3대
    await expectPgError(register(U, 4), 'P0001');
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.device_register_pending(${new Uint8Array(33)}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'n', true)`)), 'P0001');
    const W = await app(async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo('nodev@x.com', ${ARGON}, 'n')`)).rows[0]!.user_id);
    await expectPgError(register(W, 5), 'P0001');
  });
});

describe('TOTP 관리자 초기화·일회성 코드 (B2)', () => {
  const callerSession = async (user: string, tenant: string) =>
    (await q<{ id: string }>(
      `insert into app.auth_session (user_id, active_tenant_id, mfa_verified_at, mfa_method, expires_at) values ($1, $2, now(), 'totp', now() + interval '1 day') returning id`,
      [user, tenant],
    ))[0]!.id;
  const reset = (caller: string, role: 'owner' | 'admin' | 'planner', sid: string, target: string, tenant = TA) =>
    inTenant(t.db, ctx(tenant, caller, role), async (tx) => (await tx.execute<{ n: number }>(sql`select app.totp_admin_reset(${sid}, ${target}) n`)).rows[0]!.n);
  const issue = (caller: string, sid: string, target: string, code: Uint8Array) =>
    inTenant(t.db, ctx(TA, caller, 'admin'), async (tx) =>
      (await tx.execute<{ ticket_id: string }>(sql`select ticket_id from app.totp_reset_ticket_issue(${sid}, ${target}, ${h(code)}::bytea, 'in_person')`)).rows[0]!.ticket_id,
    );
  const redeem = (user: string, code: Uint8Array) =>
    app(async (tx) => (await tx.execute<{ id: string | null }>(sql`select app.totp_reset_ticket_redeem(${user}, ${h(code)}::bytea) id`)).rows[0]!.id);

  it('거부: 자기 자신·admin → owner·planner 호출자·개인 테넌트·오래된 TOTP', SLOW, async () => {
    const sAA = await callerSession(AA, TA);
    const sPA = await callerSession(PA, TA);
    const sOB = await callerSession(OB, TB);
    await expectPgError(reset(AA, 'admin', sAA, AA), 'P0001');
    await expectPgError(reset(AA, 'admin', sAA, OA), 'P0001');
    await expectPgError(reset(PA, 'planner', sPA, SA), 'P0001');
    await expectPgError(reset(OB, 'owner', sOB, OB, TB), 'P0001');
    const { session_id: pendAA } = await admit(AA, null, h(tok())); // C3: 증명 안 된 pending 세션
    await expectPgError(reset(AA, 'admin', pendAA, PA), 'P0001');
    await t.pg.query(`update app.auth_session set mfa_verified_at = now() - interval '6 minutes' where id = $1`, [sAA]);
    await expectPgError(reset(AA, 'admin', sAA, PA), 'P0001');
  });

  it('초기화: 대상 TOTP·복구 코드 삭제, 세션 전부 totp_reset, 이메일 승인 잠금 → 코드 발급·사용(1회용)·첫 기기 승인', SLOW, async () => {
    const sAA = await callerSession(AA, TA);
    const target = await callerSession(PA, TA);
    const n = await reset(AA, 'admin', sAA, PA);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(await session(target)).toMatchObject({ reason: 'totp_reset' });
    expect((await q(`select (select count(*)::int from app.user_totp where user_id = $1) t, (select count(*)::int from app.mfa_recovery_code where user_id = $1) c,
                            (select email_approval_locked from app.app_user where id = $1) l`, [PA]))[0]).toEqual({ t: 0, c: 0, l: true });
    await expectPgError(issue(AA, sAA, OA, tok()), 'P0001'); // admin → owner
    const old = tok();
    await issue(AA, sAA, PA, old);
    const code = tok();
    const ticket = await issue(AA, sAA, PA, code); // 이전 코드 취소
    const begin = () => asUser(t.db, PA, (tx) => tx.execute(sql`select app.totp_begin('\\x0102'::bytea, 1::smallint)`));
    await expectPgError(begin(), 'P0001'); // C4: 코드 redeem 전에는 재등록 시작 불가
    expect(await redeem(PA, old)).toBeNull();
    expect(await redeem(PA, code)).toBe(ticket);
    expect(await redeem(PA, code)).toBeNull(); // 1회용
    expect((await q(`select issued_by_user_id::text by, verified_method m, used_at is not null used from app.totp_reset_ticket where id = $1`, [ticket]))[0])
      .toEqual({ by: AA, m: 'in_person', used: true });
    // 첫 기기: TOTP 재등록 전에는 거부, 뒤에는 1대만
    const approveT = (dev: string) => asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_approve_by_ticket(${ticket}, ${dev})`));
    const DAP = '00000000-0000-4000-8000-0000000000e3';
    await expectPgError(approveT(DAP), 'P0001');
    await begin();
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.totp_accept(1, true, array(select sha256(convert_to(g::text, 'UTF8')) from generate_series(1, 10) g))`));
    expect((await q(`select totp_reset_pending p from app.app_user where id = $1`, [PA]))[0]).toEqual({ p: false });
    await approveT(DAP);
    expect((await q(`select status, approved_by_device_id by from app.device_key where id = $1`, [DAP]))[0]).toEqual({ status: 'active', by: null });
    expect((await q<{ l: boolean }>(`select email_approval_locked l from app.app_user where id = $1`, [PA]))[0]!.l).toBe(false);
    await expectPgError(approveT(DAP), 'P0001');
  });

  it('코드 5번 틀리면 취소, TOTP 있는 대상에는 발급 불가, 앱 컨텍스트 안에서 redeem 불가', SLOW, async () => {
    const sOA = await callerSession(OA, TA);
    await expectPgError(
      inTenant(t.db, ctx(TA, OA, 'owner'), (tx) => tx.execute(sql`select * from app.totp_reset_ticket_issue(${sOA}, ${PA}, ${h(tok())}::bytea, 'phone')`)),
      'P0001',
    ); // PA는 위에서 재등록됨
    await reset(OA, 'owner', sOA, AA);
    const code = tok();
    await inTenant(t.db, ctx(TA, OA, 'owner'), (tx) => tx.execute(sql`select * from app.totp_reset_ticket_issue(${sOA}, ${AA}, ${h(code)}::bytea, 'phone')`));
    for (let i = 0; i < 5; i++) expect(await redeem(AA, tok())).toBeNull();
    expect(await redeem(AA, code)).toBeNull();
    expect((await q(`select attempts, canceled_at is not null c from app.totp_reset_ticket where target_user_id = $1`, [AA]))[0]).toEqual({ attempts: 5, c: true });
    await expectPgError(asUser(t.db, AA, (tx) => tx.execute(sql`select app.totp_reset_ticket_redeem(${AA}, ${h(code)}::bytea)`)), 'P0001');
  });
  it('r1: 다시 초기화하면 redeem된 이전 티켓으로 재등록할 수 없다, 새 티켓만 허용', SLOW, async () => {
    const sOA = await callerSession(OA, TA);
    const iss = async (code: Uint8Array) =>
      inTenant(t.db, ctx(TA, OA, 'owner'), (tx) => tx.execute(sql`select * from app.totp_reset_ticket_issue(${sOA}, ${SA}, ${h(code)}::bytea, 'phone')`));
    const begin = () => asUser(t.db, SA, (tx) => tx.execute(sql`select app.totp_begin('\\x0102'::bytea, 1::smallint)`));
    await reset(OA, 'owner', sOA, SA);
    const c1 = tok();
    await iss(c1);
    expect(await redeem(SA, c1)).toBeTruthy();
    await reset(OA, 'owner', sOA, SA); // 재초기화
    await expectPgError(begin(), 'P0001');
    const c2 = tok();
    await iss(c2);
    await expectPgError(begin(), 'P0001'); // 새 티켓 redeem 전
    expect(await redeem(SA, c2)).toBeTruthy();
    await begin();
  });
});

describe('복구 코드 재등록·비밀번호 재설정 잠금', () => {
  it('틀린 코드 false, 맞으면 시크릿·남은 코드 폐기 + 이메일 승인 잠금', SLOW, async () => {
    const X = await app(async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo('rc@x.com', ${ARGON}, 'n')`)).rows[0]!.user_id);
    await totpOn(X);
    const codes = Array.from({ length: 10 }, tok);
    await t.pg.query(`insert into app.mfa_recovery_code (user_id, code_hash) select $1, unnest($2::bytea[])`, [X, codes.map(h)]);
    const re = (c: Uint8Array) => asUser(t.db, X, async (tx) => (await tx.execute<{ ok: boolean }>(sql`select app.totp_recovery_reenroll(${h(c)}::bytea) ok`)).rows[0]!.ok);
    expect(await re(tok())).toBe(false);
    expect(await re(codes[3]!)).toBe(true);
    expect((await q(`select (select count(*)::int from app.user_totp where user_id = $1) t, (select count(*)::int from app.mfa_recovery_code where user_id = $1) c,
                            (select email_approval_locked from app.app_user where id = $1) l`, [X]))[0]).toEqual({ t: 0, c: 0, l: true });
    expect(await re(codes[4]!)).toBe(false);
  });

  it('비밀번호 재설정 성공 = 24시간 이메일 승인 금지, 로그인 조회에 잠금 상태 포함', SLOW, async () => {
    const tk = tok();
    await app((tx) => tx.execute(sql`select app.password_reset_request('se07@x.com', ${h(tk)}::bytea, null)`));
    await app((tx) => tx.execute(sql`select app.password_reset_consume(${h(tk)}::bytea, ${ARGON})`));
    const r = (await q<{ hrs: number }>(`select round(extract(epoch from email_approval_blocked_until - now()) / 3600)::int hrs from app.app_user where id = $1`, [U]))[0]!;
    expect(r.hrs).toBe(24);
    const l = await app(async (tx) => (await tx.execute(sql`select * from app.auth_login_lookup('se07@x.com')`)).rows);
    expect(l).toEqual([{ user_id: U, password_hash: ARGON, totp_enabled: true, email_approval_locked: false, account_stamp: expect.any(String) }]);
  });
});

describe('감사 코드', () => {
  it('schema §11-2 코드가 등록돼 있다', SLOW, async () => {
    const want = [
      'device_email_approval_confirm', 'device_email_approval_request', 'refresh_pop_failed', 'sensitive_full_view',
      'session_bind_proof_failed', 'session_concurrent_revoke', 'totp_reenroll', 'totp_reset', 'totp_reset_ticket_issue',
    ];
    const r = await q<{ code: string }>(`select code from audit.action_code where code = any($1) order by code`, [want]);
    expect(r.map((x) => x.code)).toEqual(want);
  });
});
