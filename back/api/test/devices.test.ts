import { exportDevicePublicKey, generateDeviceKeyPair } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, claimsOf, orgWithKeyedPlanner, PW, startTestApp, type TestApp } from './support';

// TASK-031 서버 부분: 첫 기기 등록(키 없는 사용자만), 세션 기기 연결(dev 클레임), 키 설정 확인, 수신자 공개키 목록.
// 브라우저 역할은 crypto-core(non-extractable 키쌍)로 흉내 낸다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t?.close();
});

const call = (method: 'GET' | 'POST', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
async function login(email: string, signup = true) {
  const s = signup ? await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'n' } }) : null;
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
  return { token: l.json().accessToken as string, userId: s?.json().userId as string, tenantId: s?.json().tenantId as string };
}
const newKey = async () => b64(await exportDevicePublicKey(await generateDeviceKeyPair()));
const register = (token: string, publicKey: string) =>
  call('POST', '/devices/first', token, { publicKey, alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser', label: '내 PC', storagePersisted: true });

describe('첫 기기·세션 기기', () => {
  let me: { token: string; userId: string; tenantId: string };
  let deviceId: string;

  it('첫 기기 등록 → 이 세션의 access에 dev 클레임, 두 번째는 409(승인 경로 전용)', async () => {
    me = await login('d@x.com');
    const r = await register(me.token, await newKey());
    expect(r.statusCode).toBe(201);
    deviceId = r.json().deviceId;
    expect(claimsOf(r.json().accessToken)).toMatchObject({ dev: deviceId, sub: me.userId });
    expect((await register(me.token, await newKey())).json().error.code).toBe('keys_already_set_up');
  });

  it('곡선 위의 점이 아닌 공개키·잘못된 길이는 400', async () => {
    const other = await login('bad@x.com');
    const notOnCurve = b64(Uint8Array.from([4, ...new Array<number>(64).fill(1)]));
    expect((await register(other.token, notOnCurve)).json().error.code).toBe('bad_public_key');
    expect((await register(other.token, b64(new Uint8Array(70).fill(4)))).statusCode).toBe(400);
  });

  it('목록·키 설정 확인, 새 로그인 세션은 기기 사용 선언으로 dev를 받는다(남의 기기 404)', async () => {
    const list = await call('GET', '/devices', me.token);
    expect(list.json()).toMatchObject({ keySetupDoneAt: null, items: [{ id: deviceId, status: 'active', generation: 1 }] });
    const ack = await call('POST', '/me/key-setup-ack', me.token);
    expect(ack.statusCode).toBe(200);
    expect((await call('GET', '/devices', me.token)).json().keySetupDoneAt).toBe(ack.json().keySetupDoneAt);

    const again = await login('d@x.com', false);
    expect(claimsOf(again.token).dev).toBeNull();
    const use = await call('POST', `/devices/${deviceId}/use`, again.token);
    expect(claimsOf(use.json().accessToken).dev).toBe(deviceId);
    const stranger = await login('s@x.com');
    expect((await call('POST', `/devices/${deviceId}/use`, stranger.token)).statusCode).toBe(404);
    expect((await call('POST', '/me/key-setup-ack', stranger.token)).json().error.code).toBe('no_device');
  });

  it('수신자 공개키: 같은 조직 구성원의 active 기기 공개키, 다른 조직 사용자는 404', async () => {
    const tok = (await call('POST', '/me/active-tenant', me.token, { tenantId: me.tenantId })).json().accessToken;
    const r = await call('GET', `/recipient-keys?ownerUserId=${me.userId}`, tok);
    expect(r.json()).toMatchObject({ ownerUserId: me.userId, generation: 1, keys: [{ deviceKeyId: deviceId, alg: 'hpke-p256-sha256-aes256gcm' }] });
    expect(Buffer.from(r.json().keys[0].publicKey, 'base64url')).toHaveLength(65);
    const stranger = await login('s2@x.com');
    expect((await call('GET', `/recipient-keys?ownerUserId=${stranger.userId}`, tok)).statusCode).toBe(404);
  });
});

describe('수신자 키 세대(대리 입력)', () => {
  it('같은 조직의 다른 구성원(소유자)이 설계사 키를 받을 때도 세대가 온다(key_generation RLS 는 본인 행만)', async () => {
    const { ownerToken, planner } = await orgWithKeyedPlanner(t, 'rkgen');
    const r = await call('GET', `/recipient-keys?ownerUserId=${planner.userId}`, ownerToken);
    expect(r.json()).toMatchObject({ ownerUserId: planner.userId, generation: 1, keys: [{ deviceKeyId: planner.deviceId }] });
  });
});
