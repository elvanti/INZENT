import { describe, expect, it } from 'vitest';
import { HttpOAuthProvider, OAuthError, type OAuthProviderId } from '../../src/adapters/oauth/providers';

// 업체별 주소·코드 교환·프로필 읽기(가짜 fetch). 확인되지 않은 이메일은 버린다
type Call = { url: string; init: RequestInit };
function fakeFetch(profile: unknown, calls: Call[], tokenStatus = 200): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const body = calls.length === 1 ? { access_token: 'provider-access' } : profile;
    return new Response(JSON.stringify(body), { status: calls.length === 1 ? tokenStatus : 200 });
  }) as unknown as typeof fetch;
}
const make = (id: OAuthProviderId, profile: unknown, calls: Call[], tokenStatus?: number) =>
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
