// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, T2, fakeApi, renderApp, signedIn, signedOut } from './app-harness';
import { refreshAccessToken } from '../src/platform/api';
import { fragmentToken } from '../src/features/auth/flows';
import { useSessionStore } from '../src/state/session';

// TASK-024: 로그인·2단계·가입·조직 선택·재설정·초대·로그아웃 화면 흐름(가짜 API)
beforeEach(signedOut);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const err = (code: string, message: string, status = 401): [number, unknown] => [status, { error: { code, message, requestId: 'r' } }];

describe('로그인', () => {
  it('비밀번호 → 소속 하나면 자동 전환 → 홈, access 토큰은 메모리에만', async () => {
    const api = fakeApi({
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer a1' ? ME(T1) : ME(null)],
      'POST /v1/me/active-tenant': () => [200, { accessToken: 'a1', expiresIn: 900 }],
    });
    const set = vi.spyOn(Storage.prototype, 'setItem');
    renderApp('/login');
    type(/^이메일/, 'p@x.com');
    type(/^비밀번호/, 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: /^오늘 할 일/ })).toBeTruthy();
    expect(api.calls.map((c) => c.key).filter((k) => !k.startsWith('GET /v1/customers') && !k.startsWith('GET /v1/claims'))).toEqual(['POST /v1/auth/login', 'GET /v1/me', 'POST /v1/me/active-tenant', 'GET /v1/me']);
    expect(api.calls[2]!.body).toEqual({ tenantId: T1 });
    expect(useSessionStore.getState().accessToken).toBe('a1');
    expect(set).not.toHaveBeenCalled();
  });

  it('틀리면 서버 문구, 2단계가 켜져 있으면 코드 입력 → 복구 코드로도', async () => {
    let n = 0;
    const api = fakeApi({
      'POST /v1/auth/login': () => (n++ === 0 ? err('invalid_credentials', '이메일 또는 비밀번호가 맞지 않습니다.') : [200, { mfaRequired: true, mfaToken: 'm1' }]),
      'POST /v1/auth/login/mfa': (b) => ((b as { recoveryCode?: string }).recoveryCode ? [200, { accessToken: 'a1', expiresIn: 900 }] : err('invalid_code', '인증 코드가 맞지 않습니다.')),
      'GET /v1/me': () => [200, ME(T1)],
    });
    renderApp('/login');
    type(/^이메일/, 'p@x.com');
    type(/^비밀번호/, 'wrong');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect((await screen.findByRole('alert')).textContent).toContain('맞지 않습니다');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: '2단계 인증' })).toBeTruthy();
    type(/^인증 코드/, '123456');
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect((await screen.findByRole('alert')).textContent).toContain('인증 코드가 맞지 않습니다');
    fireEvent.click(screen.getByRole('button', { name: '복구 코드 사용' }));
    type(/^복구 코드/, 'abcd-efgh');
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByRole('heading', { name: /^오늘 할 일/ })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/login/mfa' && (c.body as { recoveryCode?: string }).recoveryCode)!.body).toEqual({ mfaToken: 'm1', recoveryCode: 'ABCD-EFGH' });
  });

  it('소속이 여럿이면 조직 선택 → 고른 조직으로 전환', async () => {
    const two = [
      { tenantId: T1, tenantName: 'A 사무소', kind: 'personal', role: 'owner' as const },
      { tenantId: T2, tenantName: 'B 지점', kind: 'org', role: 'planner' as const },
    ];
    fakeApi({
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer a2' ? ME(T2, two) : ME(null, two)],
      'POST /v1/me/active-tenant': (b) => [200, { accessToken: (b as { tenantId: string }).tenantId === T2 ? 'a2' : 'ax', expiresIn: 900 }],
    });
    renderApp('/login');
    type(/^이메일/, 'p@x.com');
    type(/^비밀번호/, 'pw');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    fireEvent.click(await screen.findByRole('button', { name: 'B 지점 · 설계사' }));
    expect(await screen.findByRole('heading', { name: /^오늘 할 일/ })).toBeTruthy();
    expect(screen.getByText('B 지점 · 설계사')).toBeTruthy();
  });
});

describe('가입·재설정·초대·로그아웃', () => {
  it('가입: 12자 미만·확인 불일치면 버튼 비활성 → 가입 후 바로 로그인해 내 조직으로', async () => {
    const api = fakeApi({
      'POST /v1/auth/signup': () => [201, { userId: 'u', tenantId: T1 }],
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer a1' ? ME(T1) : ME(null)],
      'POST /v1/me/active-tenant': () => [200, { accessToken: 'a1', expiresIn: 900 }],
    });
    renderApp('/signup');
    type('이름 (필수)', '김설계');
    type('이메일 (필수)', 'p@x.com');
    type(/^비밀번호 \(필수\)/, 'short');
    expect(screen.getByText('12자 이상으로 정해 주세요.')).toBeTruthy();
    const btn = screen.getByRole('button', { name: '가입하기' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    type(/^비밀번호 \(필수\)/, 'correct horse battery');
    type('비밀번호 확인 (필수)', 'correct horse battery');
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(await screen.findByRole('heading', { name: /^오늘 할 일/ })).toBeTruthy();
    expect(api.calls[0]!.body).toEqual({ name: '김설계', email: 'p@x.com', password: 'correct horse battery' });
  });

  it('재설정 요청은 가입 여부와 무관한 안내, 링크 토큰은 #fragment에서', async () => {
    const api = fakeApi({ 'POST /v1/auth/password-reset/request': () => [202, null], 'POST /v1/auth/password-reset/confirm': () => [204, null] });
    renderApp('/forgot-password');
    type('이메일 (필수)', 'who@x.com');
    fireEvent.click(screen.getByRole('button', { name: '재설정 링크 받기' }));
    expect((await screen.findByRole('status')).textContent).toContain('가입된 이메일이면');
    cleanup();
    const tok = 'A'.repeat(43);
    renderApp(`/reset-password#token=${tok}`);
    type(/^새 비밀번호/, 'another long passphrase');
    fireEvent.click(screen.getByRole('button', { name: '비밀번호 바꾸기' }));
    expect((await screen.findByRole('status')).textContent).toContain('모든 기기에서 로그아웃');
    expect(api.calls.at(-1)!.body).toEqual({ token: tok, password: 'another long passphrase' });
    expect(fragmentToken('#token=short')).toBeNull();
  });

  it('초대: 미로그인이면 로그인으로(돌아올 곳 유지), 로그인 상태면 수락 후 그 조직으로', async () => {
    const tok = 'B'.repeat(43);
    renderApp(`/invite#token=${tok}`);
    expect(screen.getByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
    cleanup();
    signedIn(ME(T1));
    const api = fakeApi({
      'POST /v1/auth/invitations/accept': () => [200, { tenantId: T2 }],
      'GET /v1/me': (_b, i) =>
        [200, ME(new Headers(i.headers).get('authorization') === 'Bearer a2' ? T2 : T1, [
          { tenantId: T1, tenantName: 'A', kind: 'personal', role: 'owner' },
          { tenantId: T2, tenantName: 'B 지점', kind: 'org', role: 'assistant' },
        ])],
      'POST /v1/me/active-tenant': () => [200, { accessToken: 'a2', expiresIn: 900 }],
    });
    renderApp(`/invite#token=${tok}`);
    expect(await screen.findByRole('heading', { name: /^오늘 할 일/ })).toBeTruthy();
    expect(api.calls[0]!.body).toEqual({ token: tok });
    expect(screen.getByText('B 지점 · 보조자')).toBeTruthy();
  });

  it('초대 링크 → 로그인 화면 → 회원가입 → 가입 뒤 초대 화면으로 돌아와 수락', async () => {
    const tok = 'C'.repeat(43);
    let accepted = false;
    const api = fakeApi({
      'POST /v1/auth/signup': () => [201, { userId: 'u', tenantId: T1 }],
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => {
        const auth = new Headers(i.headers).get('authorization');
        const ms = [{ tenantId: T1, tenantName: '내 사무소', kind: 'personal', role: 'owner' as const }, ...(accepted ? [{ tenantId: T2, tenantName: 'B 지점', kind: 'org', role: 'planner' as const }] : [])];
        return [200, ME(auth === 'Bearer a2' ? T2 : auth === 'Bearer a1' ? T1 : null, ms)];
      },
      'POST /v1/me/active-tenant': (b) => [200, { accessToken: (b as { tenantId: string }).tenantId === T2 ? 'a2' : 'a1', expiresIn: 900 }],
      'POST /v1/auth/invitations/accept': () => ((accepted = true), [200, { tenantId: T2 }]),
    });
    renderApp(`/invite#token=${tok}`);
    fireEvent.click(screen.getByRole('link', { name: '회원가입' }));
    type('이름 (필수)', '박설계');
    type('이메일 (필수)', 'p@x.com');
    type(/^비밀번호 \(필수\)/, 'correct horse battery');
    type('비밀번호 확인 (필수)', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(await screen.findByText('B 지점 · 설계사')).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/invitations/accept')!.body).toEqual({ token: tok });
  });

  it('로그아웃: 서버 호출 후 세션 비우고 로그인으로, 다시 로그인하면 직전 화면이 아니라 홈', async () => {
    signedIn();
    const api = fakeApi({
      'POST /v1/auth/logout': () => [204, null],
      'POST /v1/auth/login': () => [200, { accessToken: 'a1', expiresIn: 900 }],
      'GET /v1/me': () => [200, ME(T1)],
    });
    renderApp('/coverage');
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(await screen.findByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toEqual(['POST /v1/auth/logout']);
    expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
    type(/^이메일/, 'p@x.com');
    type(/^비밀번호/, 'pw');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: /^오늘 할 일/ })).toBeTruthy();
  });
});

describe('refresh', () => {
  it('동시에 여러 번 불러도 서버 refresh는 한 번(1회용 회전·재사용 감지 보호), 실패하면 세션 비움', async () => {
    signedIn();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const api = fakeApi({ 'POST /v1/auth/refresh': async () => (await gate, [200, { accessToken: 'n1', expiresIn: 900 }]) });
    const all = Promise.all([refreshAccessToken(), refreshAccessToken(), refreshAccessToken()]);
    release();
    expect(await all).toEqual(['n1', 'n1', 'n1']);
    expect(api.calls).toHaveLength(1);
    fakeApi({ 'POST /v1/auth/refresh': () => err('session_revoked', 'x') });
    expect(await refreshAccessToken()).toBeNull();
    await waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
  });
});
