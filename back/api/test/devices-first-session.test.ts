import { exportDevicePublicKey, generateDeviceKeyPair } from '@bozone/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, PW, startTestApp, type TestApp } from './support';

// D-053 T1-2 재검토 R1: 세션이 폐기됐는데(파기 시작·로그아웃) 무상태 액세스 토큰이 남아 /devices/first를 부르면
// auth_session_bind_device가 'session not found'로 거부한다. 트랜잭션은 롤백되고 응답은 500이 아니라 401(다시 로그인)이다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 180_000);
afterAll(async () => {
  await t?.close();
});

const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
const firstDevice = async (token: string) =>
  call('POST', '/devices/first', token, {
    publicKey: b64(await exportDevicePublicKey(await generateDeviceKeyPair())),
    alg: 'hpke-p256-sha256-aes256gcm',
    platform: 'browser',
  });

describe('/devices/first — 폐기된 세션의 토큰(R1)', () => {
  it('첫 기기: 세션이 폐기된 토큰이면 401 unauthorized, 기기 행은 남지 않는다', async () => {
    const s = await call('POST', '/auth/signup', null, { email: 'r1a@x.com', password: PW, name: 'n' });
    const userId = s.json().userId as string;
    const token = (await call('POST', '/auth/login', null, { email: 'r1a@x.com', password: PW })).json().accessToken as string;
    expect(token).toEqual(expect.any(String)); // 익명 요청의 401 로 통과하지 않게
    const sid = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()).sid as string;
    const n = await q<{ id: string }>(`update app.auth_session set revoked_at = now(), revoke_reason = 'logout' where id = $1 and user_id = $2 returning id`, [sid, userId]);
    expect(n).toHaveLength(1);
    const r = await firstDevice(token);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('unauthorized');
    expect((await q<{ n: number }>(`select count(*)::int n from app.device_key where user_id = $1`, [userId]))[0]!.n).toBe(0);
  });
});
