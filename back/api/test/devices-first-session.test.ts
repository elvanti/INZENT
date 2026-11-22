import { exportDevicePublicKey, generateDeviceKeyPair } from '@bozone/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, mailToken, orgWithKeyedPlanner, PW, startTestApp, type TestApp } from './support';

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
    await q(`update app.auth_session set revoked_at = now(), revoke_reason = 'logout' where user_id = $1`, [userId]);
    const r = await firstDevice(token);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('unauthorized');
    expect((await q<{ n: number }>(`select count(*)::int n from app.device_key where user_id = $1`, [userId]))[0]!.n).toBe(0);
  });

  it('파기 뒤 재시작: 최근 MFA가 있어도 파기 시작으로 세션이 폐기됐으면 401(500 아님), 세대는 그대로', async () => {
    const { planner: P } = await orgWithKeyedPlanner(t, 'r1');
    // 최근 TOTP 토큰(P.fresh)으로 요청 → 메일 링크 선언 → 유예 경과 → jobs 경로 파기(모든 세션 폐기)
    expect((await call('POST', '/key-loss/request', P.fresh)).statusCode).toBe(202);
    expect((await call('POST', '/key-loss/declare', null, { token: mailToken(t.mails.at(-1)!) })).statusCode).toBe(200);
    await t.pg.transaction(async (tx) => {
      await tx.query(`set local session_replication_role = replica`);
      await tx.query(`update app.key_generation set loss_cooldown_until = now() - interval '1 second' where user_id = $1`, [P.userId]);
    });
    await t.pg.transaction(async (tx) => {
      await tx.query(`set local role bz_jobs`);
      await tx.query(`select * from app.key_shred_begin($1, 1)`, [P.userId]);
      await tx.query(`select * from app.key_shred_batch($1, 1, 100)`, [P.userId]);
      await tx.query(`select * from app.key_shred_finish($1, 1)`, [P.userId]);
    });
    // 시계를 옮기지 않았으므로 P.fresh의 MFA는 아직 5분 안이다 → TOTP 게이트는 통과하고 세션 연결에서 거부
    const r = await firstDevice(P.fresh);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('unauthorized');
    expect(await q(`select generation, status from app.key_generation where user_id = $1 order by generation`, [P.userId])).toEqual([
      { generation: 1, status: 'shredded' },
    ]);
  });
});
