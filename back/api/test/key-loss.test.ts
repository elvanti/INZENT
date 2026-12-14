import { exportDevicePublicKey, generateDeviceKeyPair } from '@inzent/crypto-core';
import { totpAt, totpStep } from '@inzent/server-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, mailToken, orgWithKeyedPlanner, PW, startTestApp, type KeyedUser, type TestApp } from './support';

// 기기 분실 선언(0076): 요청(최근 TOTP) → 메일 링크 선언 → 유예 중 기존 기기 사용 불가 → 취소(링크·로그인) 또는 유예 뒤 첫 기기 재등록
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
const EMAIL = 'p-kl@k.com';
beforeAll(async () => {
  t = await startTestApp();
  P = (await orgWithKeyedPlanner(t, 'kl')).planner;
}, 120_000);
afterAll(async () => {
  await t?.close();
});

const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const code = () => {
  t.clock.now += 30_000; // 같은 시간 칸의 코드는 한 번만 받는다
  return totpAt(P.totp, totpStep(t.clock.now));
};
/** 새 브라우저에서 로그인(비밀번호 + TOTP). 이 토큰의 MFA는 방금 확인한 것이다 */
async function loginFresh(): Promise<string> {
  const l = await call('POST', '/auth/login', null, { email: EMAIL, password: PW });
  return (await call('POST', '/auth/login/mfa', null, { mfaToken: l.json().mfaToken, code: code() })).json().accessToken as string;
}
const lastMail = () => t.mails.at(-1)!;
async function requestAndDeclare(): Promise<{ cancel: string }> {
  const tok = await loginFresh();
  expect((await call('POST', '/devices/loss/request', tok)).statusCode).toBe(202);
  const d = await call('POST', '/auth/key-loss/declare', null, { token: mailToken(lastMail()) });
  expect(d.statusCode).toBe(200);
  return { cancel: mailToken(lastMail()) };
}
const status = async () => (await call('GET', '/devices/loss', await loginFresh())).json() as { status: string; cooldownUntil: string | null };
const register = async (token: string) =>
  call('POST', '/devices/first', token, {
    publicKey: b64(await exportDevicePublicKey(await generateDeviceKeyPair())),
    alg: 'hpke-p256-sha256-aes256gcm',
    platform: 'browser',
  });

describe('분실 선언', () => {
  it('요청은 최근 2단계 인증이 필요하고, 메일로 30분짜리 선언 링크를 보낸다', async () => {
    const stale = await loginFresh();
    t.clock.now += 6 * 60_000; // 최근 인증 5분 < 6분 < access 수명 10분
    expect((await call('POST', '/devices/loss/request', stale)).json().error.code).toBe('mfa_required');
    const tok = await loginFresh();
    expect((await call('GET', '/devices/loss', tok)).json()).toEqual({ status: 'active', declaredAt: null, cooldownUntil: null });
    const r = await call('POST', '/devices/loss/request', tok);
    expect(r.statusCode).toBe(202);
    expect(lastMail().to).toBe(EMAIL);
    expect(lastMail().text).toContain('https://app.example.com/key-loss#token=');
    expect((await call('POST', '/auth/key-loss/declare', null, { token: 'x'.repeat(43) })).json().error.code).toBe('key_loss_invalid');
  });

  it('선언하면 유예가 시작되고 기존 기기를 쓰지 못한다. 새 첫 기기도 유예가 끝나야 된다. 메일 취소 링크로 되돌린다', async () => {
    const declareToken = mailToken(lastMail());
    const d = await call('POST', '/auth/key-loss/declare', null, { token: declareToken });
    expect(d.statusCode).toBe(200);
    const cancel = mailToken(lastMail());
    expect(lastMail().text).toContain('/key-loss/cancel#token=');
    expect((await call('POST', '/auth/key-loss/declare', null, { token: declareToken })).statusCode).toBe(400); // 1회용
    const s = await status();
    expect(s.status).toBe('loss_pending');
    expect(Date.parse(s.cooldownUntil!) - Date.now()).toBeGreaterThan(23 * 3600_000);

    const tok = await loginFresh();
    expect((await call('POST', `/devices/${P.deviceId}/use`, tok)).json().error.code).toBe('device_not_found');
    expect((await register(tok)).json().error.code).toBe('key_loss_pending');

    expect((await call('POST', '/auth/key-loss/cancel', null, { token: cancel })).statusCode).toBe(204);
    expect((await call('POST', '/auth/key-loss/cancel', null, { token: cancel })).json().error.code).toBe('key_loss_invalid');
    expect((await status()).status).toBe('active');
    expect((await call('POST', `/devices/${P.deviceId}/use`, await loginFresh())).statusCode).toBe(200);
    const audits = await t.pg.query<{ action: string; method: string }>(
      `select action, meta->>'method' as method from audit.audit_log where actor_id = $1 and action like 'key_loss%' order by id`,
      [P.userId],
    );
    expect(audits.rows.map((r) => r.action)).toEqual(['key_loss_request', 'key_loss_declare', 'key_loss_cancel']);
  });

  it('로그인 취소는 최근 2단계 인증이 필요하다', async () => {
    await requestAndDeclare();
    const tok = await loginFresh();
    t.clock.now += 6 * 60_000;
    expect((await call('POST', '/devices/loss/cancel', tok)).json().error.code).toBe('mfa_required');
    expect((await call('POST', '/devices/loss/cancel', await loginFresh())).statusCode).toBe(204);
    expect((await call('POST', '/devices/loss/cancel', await loginFresh())).json().error.code).toBe('nothing_to_cancel');
  });

  it('유예가 끝나면 첫 기기 등록이 이전 기기를 폐기하고 새 세대로 시작한다(최근 2단계 인증·알림 메일)', async () => {
    const { cancel } = await requestAndDeclare();
    // DB 시각 기준 24시간이 지난 것처럼: 전이 트리거가 기한 변경을 막으므로 시험에서만 잠시 끈다
    await t.pg.exec(`alter table app.key_generation disable trigger key_generation_transition;
      update app.key_generation set loss_declared_at = now() - interval '25 hours', loss_cooldown_until = now() - interval '1 hour'
       where user_id = '${P.userId}' and status = 'loss_pending';
      alter table app.key_generation enable trigger key_generation_transition;`);
    const tok = await loginFresh();
    t.clock.now += 6 * 60_000;
    expect((await register(tok)).json().error.code).toBe('mfa_required'); // 실패하면 파기도 되돌린다
    expect((await status()).status).toBe('loss_pending');
    const r = await register(await loginFresh());
    expect(r.statusCode).toBe(201);
    expect(lastMail().subject).toContain('새 키로 다시 시작');
    const gens = await t.pg.query<{ generation: number; status: string }>(
      `select generation, status from app.key_generation where user_id = $1 order by generation`, [P.userId],
    );
    expect(gens.rows).toEqual([
      { generation: 1, status: 'shredded' },
      { generation: 2, status: 'active' },
    ]);
    const old = await t.pg.query<{ status: string; reason: string }>(
      `select status, revoke_reason reason from app.device_key where id = $1`, [P.deviceId],
    );
    expect(old.rows[0]).toEqual({ status: 'revoked', reason: 'generation_shred' });
    expect((await t.pg.query(`select 1 from audit.audit_log where actor_id = $1 and action = 'key_shred'`, [P.userId])).rows).toHaveLength(1);
    expect((await call('POST', '/auth/key-loss/cancel', null, { token: cancel })).statusCode).toBe(400);
  });
});
