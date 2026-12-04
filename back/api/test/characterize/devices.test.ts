import { exportDevicePublicKey, generateDeviceKeyPair } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, claimsOf, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(B 묶음): registerFirstDevice·ackKeySetup·listDevices. 현재 동작을 고정한다(리팩터 전후 비교용).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;

const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
const auditOf = (userId: string) =>
  q<{ action: string; entity_type: string | null; meta: Record<string, string> }>(
    `select action, entity_type, meta from audit.audit_log where actor_id = $1 and action <> 'login' order by id`,
    [userId],
  );
const deviceCount = async (userId: string) =>
  (await q<{ n: number }>(`select count(*)::int n from app.device_key where user_id = $1`, [userId]))[0]!.n;
const newKey = async () => b64(await exportDevicePublicKey(await generateDeviceKeyPair()));
const body = async () => ({ publicKey: await newKey(), alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser', label: '내 노트북', storagePersisted: true });

async function user(email: string) {
  const s = await call('POST', '/auth/signup', null, { email, password: PW, name: email });
  const l = await call('POST', '/auth/login', null, { email, password: PW });
  return { userId: s.json().userId as string, token: l.json().accessToken as string };
}

beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('registerFirstDevice', () => {
  it('성공: 201 { deviceId, accessToken(dev 포함), expiresIn }, 기기 1행·세션 바인딩, audit device_register(first_device) 1행', async () => {
    const u = await user('rf-ok@ch-dv.com');
    const r = await call('POST', '/devices/first', u.token, await body());
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ deviceId: expect.any(String), accessToken: expect.any(String), expiresIn: expect.any(Number) });
    expect(claimsOf(r.json().accessToken)).toMatchObject({ sub: u.userId, dev: r.json().deviceId });
    expect(await deviceCount(u.userId)).toBe(1);
    expect(await q(`select 1 from app.auth_session where user_id = $1 and device_key_id = $2`, [u.userId, r.json().deviceId])).toHaveLength(1);
    expect(await auditOf(u.userId)).toEqual([{ action: 'device_register', entity_type: 'device_key', meta: { method: 'first_device' } }]);
  });

  it('오류: 두 번째 첫 기기는 409 keys_already_set_up — 기기 행·audit이 늘지 않는다(원자성)', async () => {
    const u = await user('rf-dup@ch-dv.com');
    expect((await call('POST', '/devices/first', u.token, await body())).statusCode).toBe(201);
    const before = { d: await deviceCount(u.userId), a: (await auditOf(u.userId)).length };
    const r = await call('POST', '/devices/first', u.token, await body());
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'keys_already_set_up']);
    expect(await deviceCount(u.userId)).toBe(before.d);
    expect(await auditOf(u.userId)).toHaveLength(before.a);
  });

  it('오류: 곡선 밖 공개키는 400 bad_public_key(tx 전), 형식 밖 alg는 400 validation_failed, 기록 없음', async () => {
    const u = await user('rf-bad@ch-dv.com');
    const notOnCurve = b64(Uint8Array.from([4, ...new Array<number>(64).fill(1)]));
    const r = await call('POST', '/devices/first', u.token, { ...(await body()), publicKey: notOnCurve });
    expect([r.statusCode, r.json().error.code]).toEqual([400, 'bad_public_key']);
    const v = await call('POST', '/devices/first', u.token, { ...(await body()), alg: 'rsa' });
    expect([v.statusCode, v.json().error.code]).toEqual([400, 'validation_failed']);
    expect(await deviceCount(u.userId)).toBe(0);
    expect(await auditOf(u.userId)).toHaveLength(0);
  });
});

describe('ackKeySetup', () => {
  it('성공: 200 { keySetupDoneAt }, app_user에 기록, audit key_setup 1행', async () => {
    const u = await user('ak-ok@ch-dv.com');
    await call('POST', '/devices/first', u.token, await body());
    const n = (await auditOf(u.userId)).length;
    const r = await call('POST', '/me/key-setup-ack', u.token);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ keySetupDoneAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) });
    expect(await q(`select 1 from app.app_user where id = $1 and key_setup_done_at is not null`, [u.userId])).toHaveLength(1);
    expect((await auditOf(u.userId)).slice(n)).toEqual([{ action: 'key_setup', entity_type: null, meta: {} }]);
  });

  it('오류: 기기 없으면 409 no_device — key_setup_done_at null 유지, audit 없음(원자성)', async () => {
    const u = await user('ak-bad@ch-dv.com');
    const r = await call('POST', '/me/key-setup-ack', u.token);
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'no_device']);
    expect(await q(`select 1 from app.app_user where id = $1 and key_setup_done_at is null`, [u.userId])).toHaveLength(1);
    expect(await auditOf(u.userId)).toHaveLength(0);
  });
});

describe('listDevices', () => {
  it('성공: 200 { items: DeviceOut[], keySetupDoneAt }, 본인 기기만', async () => {
    const u = await user('ld-ok@ch-dv.com');
    const other = await user('ld-other@ch-dv.com');
    expect((await call('GET', '/devices', u.token)).json()).toEqual({ items: [], keySetupDoneAt: null });
    const id = (await call('POST', '/devices/first', u.token, await body())).json().deviceId;
    // 다른 사용자 기기가 실제로 있어야 "본인 기기만"을 가린다
    expect((await call('POST', '/devices/first', other.token, await body())).statusCode).toBe(201);
    await call('POST', '/me/key-setup-ack', u.token);
    const r = await call('GET', '/devices', u.token);
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toEqual([
      expect.objectContaining({ id, alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser', label: '내 노트북', status: 'active', storagePersisted: true, createdAt: expect.any(String) }),
    ]);
    expect(r.json().keySetupDoneAt).toEqual(expect.any(String));
  });

  it('오류: 토큰 없으면 401 unauthorized', async () => {
    const r = await call('GET', '/devices', null);
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'unauthorized']);
  });
});
