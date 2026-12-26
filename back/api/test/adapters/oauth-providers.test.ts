import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, verify } from 'node:crypto';
import {
  AppleOAuthProvider,
  HttpOAuthProvider,
  OAuthError,
  parseApplePrivateKey,
  type OAuthProviderId,
} from '../../src/adapters/oauth/providers';

// 업체별 주소·코드 교환·프로필 읽기(가짜 fetch). 확인되지 않은 이메일은 버린다
type Call = { url: string; init: RequestInit };
function fakeFetch(profile: unknown, calls: Call[], tokenStatus = 200): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const body = calls.length === 1 ? { access_token: 'provider-access' } : profile;
    return new Response(JSON.stringify(body), { status: calls.length === 1 ? tokenStatus : 200 });
  }) as unknown as typeof fetch;
}
const make = (id: Exclude<OAuthProviderId, 'apple'>, profile: unknown, calls: Call[], tokenStatus?: number) =>
  new HttpOAuthProvider(id, { clientId: 'cid', clientSecret: 'secret', fetchImpl: fakeFetch(profile, calls, tokenStatus) });
const args = { code: 'the-code', state: 'the-state', redirectUri: 'https://app.example.test/auth/callback/x' };

describe('소셜 로그인 업체 어댑터', () => {
  it('주소: 코드 방식, 돌아올 주소·state. 구글만 scope·계정 선택', () => {
    const n = new URL(make('naver', {}, []).authorizeUrl({ state: 's', redirectUri: 'https://r' }));
    expect(n.origin + n.pathname).toBe('https://nid.naver.com/oauth2.0/authorize');
    expect(Object.fromEntries(n.searchParams)).toEqual({ response_type: 'code', client_id: 'cid', redirect_uri: 'https://r', state: 's' });
    const g = new URL(make('google', {}, []).authorizeUrl({ state: 's', redirectUri: 'https://r' }));
    expect(g.searchParams.get('scope')).toBe('openid email profile');
    expect(g.searchParams.get('prompt')).toBe('select_account');
  });

  it('네이버: 코드 교환에 state 를 같이 보내고 response.id·email·name 을 읽는다', async () => {
    const calls: Call[] = [];
    const p = await make('naver', { resultcode: '00', response: { id: 'abc', email: 'A@Example.test', name: '홍길동' } }, calls).profile(args);
    expect(p).toEqual({ subject: 'abc', email: 'a@example.test', name: '홍길동' });
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(form.get('state')).toBe('the-state');
    expect(form.get('client_secret')).toBe('secret');
    expect((calls[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer provider-access');
  });

  it('카카오: 숫자 id, 확인된 이메일만, 이름이 없으면 별명', async () => {
    const calls: Call[] = [];
    const ok = await make('kakao', { id: 123, kakao_account: { email: 'k@example.test', is_email_valid: true, is_email_verified: true, profile: { nickname: '별명' } } }, calls).profile(args);
    expect(ok).toEqual({ subject: '123', email: 'k@example.test', name: '별명' });
    expect(new URLSearchParams(String(calls[0]!.init.body)).has('state')).toBe(false);
    const unverified = await make('kakao', { id: 5, kakao_account: { email: 'k@example.test', is_email_valid: true, is_email_verified: false } }, []).profile(args);
    expect(unverified.email).toBeNull();
  });

  it('구글: sub, email_verified 일 때만 이메일', async () => {
    expect(await make('google', { sub: 'g1', email: 'g@example.test', email_verified: true, name: 'G' }, []).profile(args)).toEqual({ subject: 'g1', email: 'g@example.test', name: 'G' });
    expect((await make('google', { sub: 'g1', email: 'g@example.test', email_verified: false }, []).profile(args)).email).toBeNull();
  });

  it('토큰 실패·고유 번호 없는 프로필은 OAuthError', async () => {
    await expect(make('google', {}, [], 400).profile(args)).rejects.toBeInstanceOf(OAuthError);
    await expect(make('naver', { resultcode: '024', message: 'x' }, []).profile(args)).rejects.toMatchObject({ reason: 'profile' });
  });
});

describe('Apple 어댑터', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const NOW = 1_800_000_000;
  const idToken = (claims: Record<string, unknown>) =>
    ['{"alg":"RS256"}', JSON.stringify(claims), 'sig'].map((x, i) => (i < 2 ? Buffer.from(x).toString('base64url') : x)).join('.');
  const claims = (over: Record<string, unknown> = {}) => ({
    iss: 'https://appleid.apple.com',
    aud: 'com.example.web',
    sub: '001234.abc.0567',
    exp: NOW + 600,
    email: 'Relay@PrivateRelay.AppleID.com',
    email_verified: 'true',
    ...over,
  });
  const apple = (token: unknown, calls: Call[] = [], status = 200) =>
    new AppleOAuthProvider({
      clientId: 'com.example.web',
      teamId: 'TEAM123456',
      keyId: 'KEY1234567',
      privateKey: pem,
      nowSec: () => NOW,
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(token), { status });
      }) as unknown as typeof fetch,
    });

  it('주소: form_post·이름과 이메일 scope', () => {
    const u = new URL(apple({}).authorizeUrl({ state: 's', redirectUri: 'https://r/v1/auth/oauth/apple/callback' }));
    expect(u.origin + u.pathname).toBe('https://appleid.apple.com/auth/authorize');
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: 'code',
      response_mode: 'form_post',
      client_id: 'com.example.web',
      redirect_uri: 'https://r/v1/auth/oauth/apple/callback',
      state: 's',
      scope: 'name email',
    });
  });

  it('client secret 은 개인 키로 서명한 ES256 JWT(팀·Services ID·Apple, 5분)', async () => {
    const calls: Call[] = [];
    await apple({ id_token: idToken(claims()) }, calls).profile(args);
    expect(calls[0]!.url).toBe('https://appleid.apple.com/auth/token');
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe('the-code');
    const [h, p, sig] = form.get('client_secret')!.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
      iss: 'TEAM123456',
      iat: NOW,
      exp: NOW + 300,
      aud: 'https://appleid.apple.com',
      sub: 'com.example.web',
    });
    const ok = verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
    expect(ok).toBe(true);
  });

  it('id_token 의 sub·확인된 이메일(문자열 "true"도), 이름은 받지 않는다', async () => {
    expect(await apple({ id_token: idToken(claims()) }).profile(args)).toEqual({
      subject: '001234.abc.0567',
      email: 'relay@privaterelay.appleid.com',
      name: null,
    });
    expect((await apple({ id_token: idToken(claims({ email_verified: false })) }).profile(args)).email).toBeNull();
  });

  it('발급자·대상·만료가 틀리거나 id_token 이 없으면 OAuthError', async () => {
    for (const bad of [{ iss: 'https://evil.example' }, { aud: 'other.client' }, { exp: NOW - 1 }, { sub: '' }])
      await expect(apple({ id_token: idToken(claims(bad)) }).profile(args)).rejects.toMatchObject({ reason: 'profile' });
    await expect(apple({ access_token: 'x' }).profile(args)).rejects.toMatchObject({ reason: 'http' });
    await expect(apple({}, [], 400).profile(args)).rejects.toBeInstanceOf(OAuthError);
  });

  it('개인 키: 한 줄(\\n) PEM 도 읽고, P-256 이 아니면 거절', () => {
    expect(parseApplePrivateKey(pem.replaceAll('\n', '\\n'))).not.toBeNull();
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(parseApplePrivateKey(rsa)).toBeNull();
    expect(parseApplePrivateKey('not a key')).toBeNull();
  });
});
