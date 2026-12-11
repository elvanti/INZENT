import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ipBlockOf, RateLimiter, RATE_RULES } from '../src/rate-limit';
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

describe('ipBlockOf', () => {
  it('IPv4 는 /24, IPv6 는 /64, IPv4 매핑은 IPv4 로', () => {
    expect(ipBlockOf('203.0.113.7')).toBe('203.0.113.0/24');
    expect(ipBlockOf('::ffff:203.0.113.200')).toBe('203.0.113.0/24');
    expect(ipBlockOf('2001:db8:0:5::1')).toBe('2001:db8:0:5::/64');
    expect(ipBlockOf('2001:0db8:0000:0005:abcd::9')).toBe('2001:db8:0:5::/64');
    expect(ipBlockOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(ipBlockOf('::1')).toBe('0:0:0:0::/64');
    expect(ipBlockOf('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(ipBlockOf('not-an-ip')).toBe('not-an-ip');
  });
});

describe('로그인 대역 한도', () => {
  let u: TestApp;
  beforeAll(async () => {
    // IP 축은 넉넉히, 대역 축만 3 으로 좁혀 IP 를 바꿔 가며 오는 시도를 본다
    u = await startTestApp({ rateRules: { loginPerIp: { max: 100, windowSec: 900 }, loginPerIpBlock: { max: 3, windowSec: 900 } } });
  }, 120_000);
  afterAll(async () => {
    await u?.close();
  });
  const login = (remoteAddress: string, n: number) =>
    u.app.inject({ method: 'POST', url: '/v1/auth/login', remoteAddress, payload: { email: `blk${n}@x.com`, password: 'wrong password!!' } });

  it('같은 /24 에서 IP·계정을 바꿔도 대역 한도에 걸리고, 다른 대역은 따로 센다', async () => {
    for (let i = 1; i <= 3; i++) expect((await login(`198.51.100.${i}`, i)).statusCode).toBe(401);
    const r = await login('198.51.100.99', 99);
    expect(r.statusCode).toBe(429);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    expect((await login('198.51.101.1', 100)).statusCode).toBe(401);
  });

  it('IPv6 는 같은 /64 를 한 대역으로 센다', async () => {
    for (let i = 1; i <= 3; i++) expect((await login(`2001:db8:0:7::${i}`, 200 + i)).statusCode).toBe(401);
    expect((await login('2001:db8:0:7:ffff::1', 299)).statusCode).toBe(429);
    expect((await login('2001:db8:0:8::1', 300)).statusCode).toBe(401);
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

  it('가입은 같은 IP 시간당 한도까지(argon2·조직 생성 남발 방지), 넘으면 해시 계산 전에 429', async () => {
    const signup = (i: number) =>
      t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: `su${i}@x.com`, password: PW, name: 'n' } });
    // beforeAll 이 이미 1회 썼다
    for (let i = 1; i < RATE_RULES.signupPerIp.max; i++) expect((await signup(i)).statusCode).toBe(201);
    const r = await signup(999);
    expect(r.statusCode).toBe(429);
    expect(r.json().error.code).toBe('rate_limited');
  });
});

describe('조직 코드 미리보기·상위자 후보 속도 제한', () => {
  it('한 사무실(같은 IP) 기준으로 넓고, 두 경로는 예산이 따로다', async () => {
    const get = (url: string) => t.app.inject({ method: 'GET', url });
    const { max } = RATE_RULES.joinPreviewPerIp;
    expect(max).toBeGreaterThanOrEqual(400 * 2); // 400명이 한 번씩 확인·재확인해도 걸리지 않게
    for (let i = 0; i < max; i++) expect((await get('/v1/join/ZZZZ9999')).statusCode).toBe(404);
    expect((await get('/v1/join/ZZZZ9999')).statusCode).toBe(429);
    expect((await get('/v1/join/ZZZZ9999/members')).statusCode).not.toBe(429); // 미리보기를 다 써도 후보 조회는 된다
    t.clock.now += RATE_RULES.joinPreviewPerIp.windowSec * 1000 + 1000;
    expect((await get('/v1/join/ZZZZ9999')).statusCode).toBe(404);
  });
});
