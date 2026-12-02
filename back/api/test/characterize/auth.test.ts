import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '@bozone/server-core';
import { bearer, claimsOf, ORIGIN, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(B 묶음): loginMfa·logout·totpConfirm·totpStepUp. 현재 동작을 고정한다(리팩터 전후 비교용).
// 핵심(baseline §4 H2 관찰): loginMfa·totpStepUp은 실패 audit을, totpConfirm은 실패 횟수를 같은 tx에서 기록하고
// 값을 반환해 커밋한 뒤 tx 밖에서 401을 던진다. tx 안 throw로 바꾸면 기록이 롤백되어 아래 "실패해도 남는다" 단언이 깨진다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;

const post = (url: string, body?: unknown, h: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url: `/v1/auth${url}`, payload: body as object | undefined, headers: h });
const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
const auditOf = (userId: string) =>
  q<{ action: string; meta: Record<string, string> }>(`select action, meta from audit.audit_log where actor_id = $1 order by id`, [userId]);
const failedCount = async (userId: string) =>
  (await q<{ n: number }>(`select failed_count::int n from app.user_totp where user_id = $1`, [userId]))[0]!.n;
const sessionCount = async (userId: string) =>
  (await q<{ n: number }>(`select count(*)::int n from app.auth_session where user_id = $1`, [userId]))[0]!.n;

function b32decode(s: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let v = 0;
  const out: number[] = [];
  for (const ch of s) {
    v = (v << 5) | A.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
/** 다음 30초 스텝의 맞는 코드(같은 스텝 재사용 거부를 피한다) */
const goodCode = (secret: Buffer) => {
  t.clock.now += 30_000;
  return totpAt(secret, totpStep(t.clock.now));
};
/** 허용 창(±1스텝) 밖의 코드 */
const badCode = (secret: Buffer) => totpAt(secret, totpStep(t.clock.now) + 1000);

async function user(email: string) {
  const s = await post('/signup', { email, password: PW, name: email });
  const l = await post('/login', { email, password: PW });
  return { userId: s.json().userId as string, token: l.json().accessToken as string, cookie: String(l.headers['set-cookie']).split(';')[0]! };
}
/** TOTP 등록까지 마친 사용자 */
async function totpUser(email: string) {
  const u = await user(email);
  const secret = b32decode((await post('/totp/setup', undefined, bearer(u.token))).json().secret);
  expect((await post('/totp/confirm', { code: goodCode(secret) }, bearer(u.token))).statusCode).toBe(200);
  return { ...u, secret };
}

beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('loginMfa', () => {
  it('성공: 200 TokenOut(amr pwd+otp), 세션 1개 생성, audit login(method totp) 1행', async () => {
    const u = await totpUser('mfa-ok@ch-au.com');
    const mfaToken = (await post('/login', { email: 'mfa-ok@ch-au.com', password: PW })).json().mfaToken as string;
    const before = { s: await sessionCount(u.userId), a: (await auditOf(u.userId)).length };
    const r = await post('/login/mfa', { mfaToken, code: goodCode(u.secret) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ accessToken: expect.any(String), expiresIn: expect.any(Number) });
    expect(claimsOf(r.json().accessToken)).toMatchObject({ sub: u.userId, amr: ['pwd', 'otp'] });
    expect(String(r.headers['set-cookie'])).toMatch(/^__Host-rt=/);
    expect(await sessionCount(u.userId)).toBe(before.s + 1);
    const a = (await auditOf(u.userId)).slice(before.a);
    expect(a).toEqual([{ action: 'login', meta: { method: 'totp' } }]);
  });

  it('오류: 틀린 코드는 401 invalid_code — 그래도 login_failed(reason totp) audit 1행과 실패 횟수는 커밋되어 남고, 세션은 안 생긴다', async () => {
    const u = await totpUser('mfa-bad@ch-au.com');
    const mfaToken = (await post('/login', { email: 'mfa-bad@ch-au.com', password: PW })).json().mfaToken as string;
    const before = { s: await sessionCount(u.userId), a: (await auditOf(u.userId)).length, f: await failedCount(u.userId) };
    const r = await post('/login/mfa', { mfaToken, code: badCode(u.secret) });
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('invalid_code');
    expect(r.headers['set-cookie']).toBeUndefined();
    expect((await auditOf(u.userId)).slice(before.a)).toEqual([{ action: 'login_failed', meta: { reason: 'totp' } }]);
    expect(await failedCount(u.userId)).toBe(before.f + 1);
    expect(await sessionCount(u.userId)).toBe(before.s);
  });

  it('오류: 틀린 백업 코드도 401 invalid_code + login_failed(reason recovery_code) 1행이 남는다', async () => {
    const u = await totpUser('mfa-rec@ch-au.com');
    const mfaToken = (await post('/login', { email: 'mfa-rec@ch-au.com', password: PW })).json().mfaToken as string;
    const n = (await auditOf(u.userId)).length;
    const r = await post('/login/mfa', { mfaToken, recoveryCode: 'AAAA-BBBB' });
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'invalid_code']);
    expect((await auditOf(u.userId)).slice(n)).toEqual([{ action: 'login_failed', meta: { reason: 'recovery_code' } }]);
  });

  it('오류: mfaToken이 아닌 토큰(access)은 401 mfa_expired, 기록 없음', async () => {
    const u = await totpUser('mfa-exp@ch-au.com');
    const n = (await auditOf(u.userId)).length;
    const r = await post('/login/mfa', { mfaToken: u.token, code: goodCode(u.secret) });
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('mfa_expired');
    expect(await auditOf(u.userId)).toHaveLength(n);
  });
});

describe('logout', () => {
  it('성공: 204, 쿠키 지움, 세션 revoked(logout), 이후 refresh 401, audit 기록 없음(고정)', async () => {
    const u = await user('lo-ok@ch-au.com');
    const n = (await auditOf(u.userId)).length;
    const r = await post('/logout', undefined, { cookie: u.cookie, origin: ORIGIN });
    expect(r.statusCode).toBe(204);
    expect(String(r.headers['set-cookie'])).toMatch(/^__Host-rt=;.*Max-Age=0/);
    expect(await q(`select 1 from app.auth_session where user_id = $1 and revoked_at is not null and revoke_reason = 'logout'`, [u.userId])).toHaveLength(1);
    expect((await post('/refresh', undefined, { cookie: u.cookie, origin: ORIGIN })).statusCode).toBe(401);
    expect(await auditOf(u.userId)).toHaveLength(n);
  });

  it('쿠키 없어도 204(멱등), 모르는 쿠키도 204', async () => {
    expect((await post('/logout', undefined, { origin: ORIGIN })).statusCode).toBe(204);
    expect((await post('/logout', undefined, { origin: ORIGIN, cookie: '__Host-rt=unknown' })).statusCode).toBe(204);
  });

  it('오류: Origin 없음·허용 밖은 403 origin_not_allowed, 세션은 그대로', async () => {
    const u = await user('lo-bad@ch-au.com');
    const headers: Record<string, string>[] = [{ cookie: u.cookie }, { cookie: u.cookie, origin: 'https://evil.example' }];
    for (const h of headers) {
      const r = await post('/logout', undefined, h);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe('origin_not_allowed');
    }
    expect(await q(`select 1 from app.auth_session where user_id = $1 and revoked_at is null`, [u.userId])).toHaveLength(1);
  });
});

describe('totpConfirm', () => {
  it('성공: 200 recoveryCodes 10개, 확정됨, audit totp_enroll 1행, 백업 코드 10개 저장', async () => {
    const u = await user('tc-ok@ch-au.com');
    const secret = b32decode((await post('/totp/setup', undefined, bearer(u.token))).json().secret);
    const r = await post('/totp/confirm', { code: goodCode(secret) }, bearer(u.token));
    expect(r.statusCode).toBe(200);
    expect(r.json().recoveryCodes).toHaveLength(10);
    expect(await q(`select 1 from app.user_totp where user_id = $1 and confirmed_at is not null`, [u.userId])).toHaveLength(1);
    expect((await auditOf(u.userId)).filter((a) => a.action === 'totp_enroll')).toHaveLength(1);
  });

  it('오류: 틀린 코드는 401 invalid_code — audit은 안 남지만 실패 횟수(failed_count)는 커밋되어 남는다, 미확정 유지', async () => {
    const u = await user('tc-bad@ch-au.com');
    const secret = b32decode((await post('/totp/setup', undefined, bearer(u.token))).json().secret);
    const n = (await auditOf(u.userId)).length;
    const r = await post('/totp/confirm', { code: badCode(secret) }, bearer(u.token));
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('invalid_code');
    expect(await failedCount(u.userId)).toBe(1);
    expect(await auditOf(u.userId)).toHaveLength(n);
    expect(await q(`select 1 from app.user_totp where user_id = $1 and confirmed_at is null`, [u.userId])).toHaveLength(1);
  });

  it('오류: 이미 확정된 뒤 다시 confirm하면 맞는 코드여도 401 invalid_code, setup 안 했으면 401 invalid_code', async () => {
    const u = await totpUser('tc-again@ch-au.com');
    expect((await post('/totp/confirm', { code: goodCode(u.secret) }, bearer(u.token))).json().error.code).toBe('invalid_code');
    const v = await user('tc-none@ch-au.com');
    const r = await post('/totp/confirm', { code: '123456' }, bearer(v.token));
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'invalid_code']);
  });
});

describe('totpStepUp', () => {
  it('성공: 200 새 access(mfa_at = 앱 시계, amr otp), 세션 mfa 갱신, audit step_up(method totp) 1행', async () => {
    const u = await totpUser('su-ok@ch-au.com');
    const n = (await auditOf(u.userId)).length;
    const r = await post('/totp/verify', { code: goodCode(u.secret) }, bearer(u.token));
    expect(r.statusCode).toBe(200);
    expect(claimsOf(r.json().accessToken)).toMatchObject({ sub: u.userId, mfa_at: Math.floor(t.clock.now / 1000) });
    expect(await q(`select 1 from app.auth_session where user_id = $1 and mfa_verified_at is not null`, [u.userId])).toHaveLength(1);
    expect((await auditOf(u.userId)).slice(n)).toEqual([{ action: 'step_up', meta: { method: 'totp' } }]);
  });

  it('오류: 틀린 코드는 401 invalid_code — 그래도 step_up_failed audit 1행과 실패 횟수는 커밋되어 남고, 세션 mfa는 안 바뀐다', async () => {
    const u = await totpUser('su-bad@ch-au.com');
    const n = (await auditOf(u.userId)).length;
    const r = await post('/totp/verify', { code: badCode(u.secret) }, bearer(u.token));
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('invalid_code');
    expect((await auditOf(u.userId)).slice(n)).toEqual([{ action: 'step_up_failed', meta: {} }]);
    expect(await failedCount(u.userId)).toBe(1);
    expect(await q(`select 1 from app.auth_session where user_id = $1 and mfa_verified_at is not null`, [u.userId])).toHaveLength(0);
  });

  it('오류: 5회 실패하면 잠금 — 6번째는 맞는 코드여도 429 totp_locked, 실패 audit은 5행', async () => {
    const u = await totpUser('su-lock@ch-au.com');
    const n = (await auditOf(u.userId)).length;
    for (let i = 0; i < 5; i++) expect((await post('/totp/verify', { code: badCode(u.secret) }, bearer(u.token))).statusCode).toBe(401);
    const r = await post('/totp/verify', { code: goodCode(u.secret) }, bearer(u.token));
    expect([r.statusCode, r.json().error.code]).toEqual([429, 'totp_locked']);
    expect((await auditOf(u.userId)).slice(n).map((a) => a.action)).toEqual(Array(5).fill('step_up_failed'));
  });

  it('오류: 토큰 없으면 401 unauthorized', async () => {
    const r = await post('/totp/verify', { code: '123456' });
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'unauthorized']);
  });
});
