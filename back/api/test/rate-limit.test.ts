import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RateLimiter, RATE_RULES } from '../src/rate-limit';
import { PW, startTestApp, type TestApp } from './support';

vi.setConfig({ testTimeout: 60_000 });
describe('RateLimiter', () => {
  it('창 안 한도까지 허용, 넘으면 남은 초, 창이 지나면 다시', () => {
    let now = 0;
    const l = new RateLimiter(() => now);
    const rule = { max: 2, windowSec: 60 };
    expect([l.take('k', rule), l.take('k', rule)]).toEqual([null, null]);
    expect(l.take('k', rule)).toBe(60);
    now = 30_000;
    expect(l.take('k', rule)).toBe(30);
    expect(l.take('other', rule)).toBeNull();
    now = 60_000;
    expect(l.take('k', rule)).toBeNull();
  });
});

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp({ realRateLimits: true });
  await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'rl@x.com', password: PW, name: 'n' } });
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('인증 경로 속도 제한', () => {
  it('같은 email 로그인 시도는 15분에 10회까지, 넘으면 429 + retry-after(맞는 비밀번호라도)', async () => {
    const tryLogin = (password: string) => t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'rl@x.com', password } });
    for (let i = 0; i < RATE_RULES.loginPerEmail.max; i++) expect((await tryLogin('wrong password!!')).statusCode).toBe(401);
    const r = await tryLogin(PW);
    expect(r.statusCode).toBe(429);
    expect(r.json().error.code).toBe('rate_limited');
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    t.clock.now += 15 * 60_000 + 1000;
    expect((await tryLogin(PW)).statusCode).toBe(200);
  });

  it('재설정 요청은 같은 email 시간당 3회까지(없는 계정도 같은 규칙 — 존재 노출 없음)', async () => {
    const req = (email: string) => t.app.inject({ method: 'POST', url: '/v1/auth/password-reset/request', payload: { email } });
    for (let i = 0; i < 3; i++) expect((await req('ghost@x.com')).statusCode).toBe(202);
    expect((await req('ghost@x.com')).statusCode).toBe(429);
    expect((await req('rl@x.com')).statusCode).toBe(202);
  });
});
