// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, fakeApi, renderApp, signedIn, signedOut } from './app-harness';
import { parsePending, readCallback } from '../src/features/auth/model/oauth';
import { useSessionStore } from '../src/state/session';

// 소셜 로그인: 로그인·가입 화면 버튼(최근 사용 표시) → 업체 → /auth/callback/<업체> 에서 로그인·2단계·가입 채우기·연동
const assign = vi.hoisted(() => vi.fn());
vi.mock('../src/features/auth/browser', async (orig) => ({
  ...(await orig<typeof import('../src/features/auth/browser')>()),
  goToProvider: assign,
}));

beforeEach(() => {
  signedOut();
  localStorage.clear();
  sessionStorage.clear();
  assign.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const PROVIDERS = { 'GET /v1/auth/oauth/providers': () => [200, { providers: ['naver', 'kakao'] }] as [number, unknown] };
const pending = (v: object) => sessionStorage.setItem('bz.oauth', JSON.stringify(v));
const home = { 'GET /v1/me': () => [200, ME(T1)] as [number, unknown] };

describe('로그인 화면의 소셜 버튼', () => {
  it('켜진 업체만 보이고, 누르면 이어 가기 정보를 남기고 서버가 준 주소로 떠난다', async () => {
    const api = fakeApi({
      ...PROVIDERS,
      'POST /v1/auth/oauth/naver/start': () => [200, { url: 'https://idp.example.test/authorize?state=s' }],
    });
    renderApp('/login', { from: '/claims' });
    fireEvent.click(await screen.findByRole('button', { name: '네이버로 로그인' }));
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://idp.example.test/authorize?state=s'));
    expect(JSON.parse(sessionStorage.getItem('bz.oauth')!)).toEqual({ provider: 'naver', intent: 'login', from: '/claims' });
    expect(api.calls.some((c) => c.key === 'POST /v1/auth/oauth/naver/start')).toBe(true);
  });

  it('시안 순서(카카오·네이버·Google·Apple)로 켜진 업체만, 가름줄은 "또는 간편 로그인"', async () => {
    fakeApi({ 'GET /v1/auth/oauth/providers': () => [200, { providers: ['naver', 'kakao', 'google', 'apple'] }] });
    renderApp('/login');
    await screen.findByRole('button', { name: 'Apple로 로그인' });
    const names = screen.getAllByRole('button').map((b) => b.textContent).filter((t) => t?.endsWith('로 로그인'));
    expect(names).toEqual(['카카오로 로그인', '네이버로 로그인', 'Google로 로그인', 'Apple로 로그인']);
    expect(screen.getByText('또는 간편 로그인')).toBeTruthy();
  });

  it('최근에 쓴 방법에 "최근 사용"을 붙인다(이 브라우저 기준)', async () => {
    fakeApi(PROVIDERS);
    localStorage.setItem('bz.lastLogin', 'kakao');
    renderApp('/login');
    expect((await screen.findByRole('button', { name: /카카오로 로그인/ })).textContent).toContain('최근 사용');
    expect(screen.getByRole('button', { name: '네이버로 로그인' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '로그인' })).toBeTruthy();
  });

  it('가입 화면은 "가입" 버튼이고 최근 사용은 붙이지 않는다', async () => {
    fakeApi(PROVIDERS);
    localStorage.setItem('bz.lastLogin', 'kakao');
    renderApp('/signup');
    expect(await screen.findByRole('button', { name: '카카오로 가입' })).toBeTruthy();
  });

  it('이메일로 로그인했으면 이메일 로그인 버튼에 붙는다', async () => {
    fakeApi(PROVIDERS);
    localStorage.setItem('bz.lastLogin', 'email');
    renderApp('/login');
    expect(await screen.findByRole('button', { name: /^로그인최근 사용$/ })).toBeTruthy();
  });

  it('업체 목록을 못 받으면 소셜 버튼만 빠진다', async () => {
    fakeApi({});
    renderApp('/login');
    expect(screen.getByRole('button', { name: '로그인' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('또는 간편 로그인')).toBeNull());
  });
});

describe('업체에서 돌아온 뒤', () => {
  const back = '/auth/callback/naver?code=c1&state=s1';

  it('Apple: API 중계가 넘긴 주소(/auth/callback/apple?code&state)에서 다른 업체와 같이 마친다', async () => {
    const api = fakeApi({ ...home, 'POST /v1/auth/oauth/apple/login': () => [200, { accessToken: 'a1', expiresIn: 600 }] });
    pending({ provider: 'apple', intent: 'login', from: '/' });
    renderApp('/auth/callback/apple?code=c1&state=s1');
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/oauth/apple/login')!.body).toEqual({ code: 'c1', state: 's1' });
    expect(localStorage.getItem('bz.lastLogin')).toBe('apple');
  });

  it('Apple 에서 취소하면(중계가 error=denied 로 넘김) 취소 안내', async () => {
    fakeApi({});
    pending({ provider: 'apple', intent: 'login' });
    renderApp('/auth/callback/apple?error=denied');
    expect((await screen.findByRole('alert')).textContent).toContain('Apple 로그인을 취소했습니다.');
  });

  it('연동된 계정이면 로그인하고 가려던 곳으로, 최근 사용은 그 업체', async () => {
    const api = fakeApi({ ...home, 'POST /v1/auth/oauth/naver/login': () => [200, { accessToken: 'a1', expiresIn: 600 }] });
    pending({ provider: 'naver', intent: 'login', from: '/' });
    renderApp(back);
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/oauth/naver/login')!.body).toEqual({ code: 'c1', state: 's1' });
    expect(useSessionStore.getState().accessToken).toBe('a1');
    expect(localStorage.getItem('bz.lastLogin')).toBe('naver');
    expect(sessionStorage.getItem('bz.oauth')).toBeNull();
  });

  it('2단계 인증을 켠 계정은 로그인 화면의 2단계로 이어 간다', async () => {
    const api = fakeApi({
      ...PROVIDERS,
      ...home,
      'POST /v1/auth/oauth/naver/login': () => [200, { mfaRequired: true, mfaToken: 'm1' }],
      'POST /v1/auth/login/mfa': () => [200, { accessToken: 'a1', expiresIn: 600 }],
    });
    pending({ provider: 'naver', intent: 'login' });
    renderApp(back);
    expect(await screen.findByRole('heading', { name: '2단계 인증' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('인증 코드 1번째 자리'), { target: { value: '123456' } });
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/login/mfa')!.body).toEqual({ mfaToken: 'm1', code: '123456' });
    expect(localStorage.getItem('bz.lastLogin')).toBe('naver');
  });

  it('연동이 없으면 가입 화면을 이름·이메일로 채우고, 가입하면 소셜 계정을 붙인다(비밀번호는 직접)', async () => {
    const api = fakeApi({
      ...PROVIDERS,
      'POST /v1/auth/oauth/naver/login': () => [
        200,
        { signupRequired: true, signupToken: 'st', email: 'social@example.test', name: '소셜가입', emailTaken: false },
      ],
      'POST /v1/auth/signup': () => [201, { userId: 'u', tenantId: T1 }],
      'POST /v1/auth/login': () => [200, { accessToken: 'a1', expiresIn: 600 }],
      ...home,
    });
    pending({ provider: 'naver', intent: 'login' });
    renderApp(back);
    expect(await screen.findByText(/네이버 계정 정보로 이름·이메일을 채웠습니다/)).toBeTruthy();
    // 이미 소셜 계정을 확인했으니 가입 화면의 소셜 버튼은 다시 보이지 않는다
    expect(screen.queryByRole('button', { name: '네이버로 가입' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /개인으로 시작/ }));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(await screen.findByRole('heading', { name: '계정 정보' })).toBeTruthy();
    expect((screen.getByLabelText('이름 (필수)') as HTMLInputElement).value).toBe('소셜가입');
    expect((screen.getByLabelText('이메일 (필수)') as HTMLInputElement).value).toBe('social@example.test');
    type(/^비밀번호 \(필수\)/, 'correct horse battery');
    type('비밀번호 확인 (필수)', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByRole('button', { name: '가입하기' }));
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/signup')!.body).toEqual({
      name: '소셜가입',
      email: 'social@example.test',
      password: 'correct horse battery',
      oauthToken: 'st',
    });
    expect(localStorage.getItem('bz.lastLogin')).toBe('naver');
  });

  it('업체 이메일로 이미 가입했으면 자동으로 붙이지 않고 로그인 뒤 연동하라고 안내한다', async () => {
    fakeApi({
      'POST /v1/auth/oauth/naver/login': () => [
        200,
        { signupRequired: true, signupToken: 'st', email: 'p@x.com', name: null, emailTaken: true },
      ],
    });
    pending({ provider: 'naver', intent: 'login' });
    renderApp(back);
    expect((await screen.findByRole('alert')).textContent).toContain('p@x.com로 이미 가입한 계정이 있습니다');
    expect(screen.getByRole('link', { name: '로그인으로' })).toBeTruthy();
  });

  it('이어 가기 정보가 없거나 업체가 다르거나 사용자가 취소했으면 서버를 부르지 않는다', async () => {
    const api = fakeApi({});
    renderApp(back);
    expect((await screen.findByRole('alert')).textContent).toContain('처음부터 다시');
    cleanup();
    pending({ provider: 'kakao', intent: 'login' });
    renderApp(back);
    expect((await screen.findByRole('alert')).textContent).toContain('처음부터 다시');
    cleanup();
    pending({ provider: 'naver', intent: 'login' });
    renderApp('/auth/callback/naver?error=access_denied&state=s1');
    expect((await screen.findByRole('alert')).textContent).toContain('네이버 로그인을 취소했습니다');
    expect(api.calls.filter((c) => c.key.startsWith('POST'))).toEqual([]);
  });

  it('업체 장애(502)는 업체 이름으로 안내한다', async () => {
    fakeApi({ 'POST /v1/auth/oauth/naver/login': () => [502, { error: { code: 'internal_error', message: '서버 오류' } }] });
    pending({ provider: 'naver', intent: 'login' });
    renderApp(back);
    expect((await screen.findByRole('alert')).textContent).toContain('네이버에서 계정 정보를 받지 못했습니다');
  });
});

describe('보안 설정의 연동', () => {
  it('연동하기 → 업체 → 돌아오면 보안 설정에 연동됨, 해제도 된다', async () => {
    let linked = false;
    const api = fakeApi({
      ...PROVIDERS,
      ...home,
      'GET /v1/auth/oauth/identities': () => [
        200,
        { items: linked ? [{ provider: 'naver', email: 'me@naver.example.test', linkedAt: '2026-12-21T00:00:00Z' }] : [] },
      ],
      'POST /v1/auth/oauth/naver/link/start': () => [200, { url: 'https://idp.example.test/authorize?state=l' }],
      'POST /v1/auth/oauth/naver/link': () => ((linked = true), [204, null]),
      'DELETE /v1/auth/oauth/identities/naver': () => ((linked = false), [204, null]),
      'GET /v1/devices': () => [200, { items: [] }],
      'GET /v1/key-loss': () => [200, { status: 'none' }],
    });
    signedIn();
    renderApp('/security');
    fireEvent.click(await screen.findByRole('button', { name: '네이버 연동하기' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://idp.example.test/authorize?state=l'));
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/oauth/naver/link/start')!.auth).toBe('Bearer tok');
    expect(JSON.parse(sessionStorage.getItem('bz.oauth')!)).toEqual({ provider: 'naver', intent: 'link' });

    cleanup();
    renderApp('/auth/callback/naver?code=c2&state=l');
    expect(await screen.findByText('네이버 계정을 연동했습니다.')).toBeTruthy();
    expect(screen.getByText('me@naver.example.test')).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/oauth/naver/link')!.auth).toBe('Bearer tok');

    fireEvent.click(screen.getByRole('button', { name: '네이버 연동 해제' }));
    expect(await screen.findByRole('button', { name: '네이버 연동하기' })).toBeTruthy();
  });
});

describe('소셜 로그인 순수 로직', () => {
  it('이어 가기 정보는 이 사이트 안 경로만 받는다(외부 주소로 돌려보내지 않는다)', () => {
    expect(parsePending(JSON.stringify({ provider: 'naver', intent: 'login', from: '//evil.example' }))).toEqual({
      provider: 'naver',
      intent: 'login',
      from: undefined,
      signupPath: undefined,
    });
    expect(parsePending(JSON.stringify({ provider: 'facebook', intent: 'login' }))).toBeNull();
    expect(parsePending('not json')).toBeNull();
  });
  it('돌아온 주소: code·state, 취소(error), 그 밖', () => {
    expect(readCallback('?code=a&state=b')).toEqual({ kind: 'code', code: 'a', state: 'b' });
    expect(readCallback('?error=access_denied&state=b')).toEqual({ kind: 'denied' });
    expect(readCallback('?code=a')).toEqual({ kind: 'invalid' });
  });
});
