import { totpAt, totpStep } from '@yuzu/server-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OAuthError, type OAuthProfile, type OAuthProvider } from '../src/adapters/oauth/providers';
import { bearer, ORIGIN, PW, startTestApp, type TestApp } from './support';

// 소셜 로그인(0089): ① 로그인 화면 → 연동된 계정이면 로그인, 없으면 가입 화면 채우기(가입하면 붙는다)
// ② 로그인한 사람의 연동 붙이기·목록·떼기. state 는 시작한 브라우저(쿠키)에서만, 연동은 시작한 세션에서만 마친다
vi.setConfig({ testTimeout: 60_000 });

/** 가짜 업체: code 마다 정해 둔 프로필. 'broken' 은 업체 장애 */
class FakeProvider implements OAuthProvider {
  readonly profiles = new Map<string, OAuthProfile>();
  readonly seen: { code: string; redirectUri: string }[] = [];
  authorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    const u = new URL('https://idp.example.test/authorize');
    u.searchParams.set('state', state);
    u.searchParams.set('redirect_uri', redirectUri);
    return u.toString();
  }
  async profile({ code, redirectUri }: { code: string; state: string; redirectUri: string }) {
    this.seen.push({ code, redirectUri });
    const p = this.profiles.get(code);
    if (!p) throw new OAuthError('http');
    return p;
  }
}

let t: TestApp;
const naver = new FakeProvider();
const kakao = new FakeProvider();
const apple = new FakeProvider();
beforeAll(async () => {
  t = await startTestApp({ oauth: { naver, kakao, apple } });
  naver.profiles.set('n-new', { subject: 'naver-1', email: 'social@example.test', name: '소셜가입' });
  naver.profiles.set('n-taken', { subject: 'naver-2', email: 'pw-user@example.test', name: '기존' });
  kakao.profiles.set('k-1', { subject: '4242', email: null, name: '카카오닉' });
  apple.profiles.set('a-1', { subject: '001234.abc.0567', email: 'relay@privaterelay.appleid.com', name: null });
}, 120_000);
afterAll(async () => {
  await t?.close();
});

const req = (method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) =>
  t.app.inject({ method, url: `/v1/auth${url}`, payload: body as object | undefined, headers });
const cookies = (r: { headers: Record<string, unknown> }) => {
  const v = r.headers['set-cookie'];
  return (Array.isArray(v) ? v : v ? [String(v)] : []) as string[];
};
/** 시작 → (업체에서 돌아온 것처럼) state·쿠키 */
async function start(provider: string, token?: string) {
  const r = await req('POST', `/oauth/${provider}${token ? '/link' : ''}/start`, undefined, token ? bearer(token) : {});
  expect(r.statusCode).toBe(200);
  const state = new URL(r.json().url).searchParams.get('state')!;
  const c = cookies(r).find((x) => x.startsWith('__Host-oauth='))!;
  expect(c).toMatch(/^__Host-oauth=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
  return { state, cookie: c.split(';')[0]! };
}
const callback = (
  provider: string,
  kind: 'login' | 'link',
  code: string,
  s: { state: string; cookie: string },
  token?: string,
) =>
  req('POST', `/oauth/${provider}/${kind}`, { code, state: s.state }, {
    origin: ORIGIN,
    cookie: s.cookie,
    ...(token ? bearer(token) : {}),
  });
async function signupLogin(email: string) {
  expect((await req('POST', '/signup', { email, password: PW, name: '사용자' })).statusCode).toBe(201);
  const l = await req('POST', '/login', { email, password: PW });
  return l.json().accessToken as string;
}

describe('소셜 로그인', () => {
  it('켜진 업체만 알려 준다', async () => {
    expect((await req('GET', '/oauth/providers')).json()).toEqual({ providers: ['naver', 'kakao', 'apple'] });
    expect((await req('POST', '/oauth/google/start')).statusCode).toBe(404);
  });

  it('돌아올 주소는 웹의 /auth/callback/<업체>', async () => {
    const r = await req('POST', '/oauth/naver/start');
    expect(new URL(r.json().url).searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/callback/naver`);
  });

  it('Apple 은 API 중계 주소로 돌아오고(form_post), 중계는 code·state 만 웹 콜백으로 넘긴다(이름은 버린다)', async () => {
    const s = await start('apple');
    const r = await req('POST', '/oauth/apple/start');
    expect(new URL(r.json().url).searchParams.get('redirect_uri')).toBe(`${ORIGIN}/v1/auth/oauth/apple/callback`);
    const relay = (form: string) =>
      t.app.inject({
        method: 'POST',
        url: '/v1/auth/oauth/apple/callback',
        payload: form,
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://appleid.apple.com' },
      });
    const user = encodeURIComponent(JSON.stringify({ name: { firstName: '길동', lastName: '홍' }, email: 'x@example.test' }));
    const ok = await relay(`code=a-1&state=${encodeURIComponent(s.state)}&user=${user}`);
    expect(ok.statusCode).toBe(303);
    const to = new URL(String(ok.headers.location));
    expect(to.origin + to.pathname).toBe(`${ORIGIN}/auth/callback/apple`);
    expect(Object.fromEntries(to.searchParams)).toEqual({ code: 'a-1', state: s.state });
    expect(ok.headers['cache-control']).toBe('no-store');
    expect((await relay('error=user_cancelled_authorize&state=x')).headers.location).toBe(`${ORIGIN}/auth/callback/apple?error=denied`);
    expect((await relay('state=only')).headers.location).toBe(`${ORIGIN}/auth/callback/apple`);
    // 웹이 같은 출처 POST 로 마친다(쿠키·state 확인은 다른 업체와 같다). 업체가 이름을 주지 않으면 가입 화면에서 적는다
    const done = await callback('apple', 'login', 'a-1', s);
    expect(done.json()).toMatchObject({ signupRequired: true, email: 'relay@privaterelay.appleid.com', name: null });
    expect(apple.seen.at(-1)!.redirectUri).toBe(`${ORIGIN}/v1/auth/oauth/apple/callback`);
  });

  it('form 본문은 Apple 중계 라우트만 받는다(다른 경로는 교차 사이트 form POST 를 받지 않는다)', async () => {
    const s = await start('naver');
    const r = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/oauth/naver/login',
      payload: `code=n-new&state=${encodeURIComponent(s.state)}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN, cookie: s.cookie },
    });
    expect(r.statusCode).toBe(415);
  });

  it('연동이 없으면 가입 정보를 돌려주고, 그 토큰으로 가입하면 붙어서 다음부터 소셜 로그인이 된다', async () => {
    const r = await callback('naver', 'login', 'n-new', await start('naver'));
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b).toMatchObject({ signupRequired: true, email: 'social@example.test', name: '소셜가입', emailTaken: false });
    // 쿠키는 한 번 쓰면 지운다
    expect(cookies(r).some((c) => /^__Host-oauth=;.*Max-Age=0$/.test(c))).toBe(true);

    const s = await req('POST', '/signup', {
      email: 'social@example.test',
      password: PW,
      name: '소셜가입',
      oauthToken: b.signupToken,
    });
    expect(s.statusCode).toBe(201);

    const again = await callback('naver', 'login', 'n-new', await start('naver'));
    expect(again.statusCode).toBe(200);
    expect(again.json().accessToken).toEqual(expect.any(String));
    // 세션 쿠키(refresh)와 oauth 쿠키 지우기가 같이 나간다
    expect(cookies(again).some((c) => c.startsWith('__Host-rt='))).toBe(true);
    const audits = await t.pg.query<{ action: string; method: string }>(
      `select action, meta->>'method' as method from audit.audit_log where action in ('oauth_link','login') order by id`,
    );
    expect(audits.rows).toEqual(
      expect.arrayContaining([
        { action: 'oauth_link', method: 'naver' },
        { action: 'login', method: 'oauth_naver' },
      ]),
    );
  });

  it('업체 이메일로 이미 가입한 계정이 있으면 자동으로 붙이지 않고 알린다', async () => {
    await signupLogin('pw-user@example.test');
    const r = await callback('naver', 'login', 'n-taken', await start('naver'));
    expect(r.json()).toMatchObject({ signupRequired: true, emailTaken: true });
  });

  it('다른 브라우저(쿠키 없음·다른 쿠키)·만료·다른 업체 state 는 거절', async () => {
    const s = await start('naver');
    const other = await start('naver');
    expect((await callback('naver', 'login', 'n-new', { ...s, cookie: '' })).statusCode).toBe(400);
    expect((await callback('naver', 'login', 'n-new', { ...s, cookie: other.cookie })).statusCode).toBe(400);
    expect((await callback('kakao', 'login', 'k-1', s)).statusCode).toBe(400);
    const late = await start('naver');
    t.clock.now += 11 * 60_000;
    expect((await callback('naver', 'login', 'n-new', late)).json().error.code).toBe('oauth_state_invalid');
    // Origin 이 없으면 거절(쿠키로 동작하는 경로)
    const s2 = await start('naver');
    const noOrigin = await req('POST', '/oauth/naver/login', { code: 'n-new', state: s2.state }, { cookie: s2.cookie });
    expect(noOrigin.statusCode).toBe(403);
  });

  it('업체 장애는 502(5xx 는 내부 오류로 가린다)', async () => {
    const r = await callback('naver', 'login', 'broken', await start('naver'));
    expect(r.statusCode).toBe(502);
    expect(r.json().error.code).toBe('internal_error');
  });

  it('만료되거나 위조된 가입 토큰으로는 가입 전에 거절(계정을 만들지 않는다)', async () => {
    const r = await req('POST', '/signup', { email: 'fake@example.test', password: PW, name: 'x', oauthToken: 'a.b.c' });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('oauth_signup_expired');
    expect((await req('POST', '/login', { email: 'fake@example.test', password: PW })).statusCode).toBe(401);
  });

  it('TOTP 를 켠 계정은 소셜 로그인도 2단계를 거친다', async () => {
    const token = await signupLogin('totp-social@example.test');
    const link = await callback('kakao', 'link', 'k-1', await start('kakao', token), token);
    expect(link.statusCode).toBe(204);
    const setup = await req('POST', '/totp/setup', undefined, bearer(token));
    const secret = b32decode(setup.json().secret);
    const code = () => totpAt(secret, totpStep(t.clock.now));
    expect((await req('POST', '/totp/confirm', { code: code() }, bearer(token))).statusCode).toBe(200);
    t.clock.now += 60_000;
    const r = await callback('kakao', 'login', 'k-1', await start('kakao'));
    expect(r.json()).toMatchObject({ mfaRequired: true });
    expect(r.json().accessToken).toBeUndefined();
    const m = await req('POST', '/login/mfa', { mfaToken: r.json().mfaToken, code: code() });
    expect(m.statusCode).toBe(200);
  });
});

describe('연동 붙이기·떼기', () => {
  it('로그인한 사람이 붙이고, 목록에 보이고, 떼면 소셜 로그인이 가입 안내로 돌아간다', async () => {
    const token = await signupLogin('linker@example.test');
    expect((await req('GET', '/oauth/identities', undefined, bearer(token))).json()).toEqual({ items: [] });
    naver.profiles.set('n-link', { subject: 'naver-link', email: 'linker@naver.example.test', name: null });
    const r = await callback('naver', 'link', 'n-link', await start('naver', token), token);
    expect(r.statusCode).toBe(204);
    const list = (await req('GET', '/oauth/identities', undefined, bearer(token))).json();
    expect(list.items).toEqual([{ provider: 'naver', email: 'linker@naver.example.test', linkedAt: expect.any(String) }]);
    expect((await callback('naver', 'login', 'n-link', await start('naver'))).json().accessToken).toEqual(expect.any(String));

    // 같은 업체를 또 붙이면 409
    naver.profiles.set('n-link2', { subject: 'naver-link-2', email: null, name: null });
    const dup = await callback('naver', 'link', 'n-link2', await start('naver', token), token);
    expect(dup.json().error.code).toBe('oauth_already_linked');

    expect((await req('DELETE', '/oauth/identities/naver', undefined, bearer(token))).statusCode).toBe(204);
    expect((await req('DELETE', '/oauth/identities/naver', undefined, bearer(token))).statusCode).toBe(404);
    expect((await callback('naver', 'login', 'n-link', await start('naver'))).json()).toMatchObject({
      signupRequired: true,
    });
  });

  it('다른 사람에게 붙은 소셜 계정은 붙이지 못한다', async () => {
    const token = await signupLogin('second@example.test');
    const r = await callback('naver', 'link', 'n-new', await start('naver', token), token);
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('oauth_identity_taken');
  });

  it('연동은 시작한 사람·세션에서만 마친다(로그인 state 로 연동하거나 남의 토큰으로 마치지 못한다)', async () => {
    const a = await signupLogin('owner-a@example.test');
    const b = await signupLogin('owner-b@example.test');
    naver.profiles.set('n-x', { subject: 'naver-x', email: null, name: null });
    expect((await callback('naver', 'link', 'n-x', await start('naver', a), b)).statusCode).toBe(400);
    expect((await callback('naver', 'link', 'n-x', await start('naver'), a)).statusCode).toBe(400);
    expect((await callback('naver', 'link', 'n-x', await start('naver', a))).statusCode).toBe(401);
    expect((await req('POST', '/oauth/naver/link/start')).statusCode).toBe(401);
  });
});

function b32decode(s: string) {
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
