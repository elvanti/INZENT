// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, T2, fakeApi, renderApp, signedIn, signedOut } from './app-harness';
import { refreshAccessToken } from '../src/platform/api';
import { fragmentToken } from '../src/features/auth/flows';
import { useSessionStore } from '../src/state/session';

// TASK-024: 로그인·2단계·가입·조직 선택·재설정·초대·로그아웃 화면 흐름(가짜 API)
beforeEach(() => {
  signedOut();
  // 최근 로그인 방법(localStorage)이 앞 테스트에서 남아 버튼 이름에 '최근 사용'이 붙지 않게
  localStorage.clear();
});
/** 소셜 로그인 버튼(켜진 업체 목록)은 로그인·가입 화면이 열릴 때마다 받는다 — 흐름 검사에서는 뺀다 */
const notOAuth = (k: string) => !k.startsWith('GET /v1/auth/oauth/');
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
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.map((c) => c.key).filter((k) => notOAuth(k) && !k.startsWith('GET /v1/customers') && !k.startsWith('GET /v1/claims'))).toEqual(['POST /v1/auth/login', 'GET /v1/me', 'POST /v1/me/active-tenant', 'GET /v1/me']);
    expect(api.calls.find((c) => c.key === 'POST /v1/me/active-tenant')!.body).toEqual({ tenantId: T1 });
    expect(useSessionStore.getState().accessToken).toBe('a1');
    // 저장소에는 최근 로그인 방법(이름)만 남는다. 토큰·이메일은 남지 않는다
    expect(set.mock.calls).toEqual([['bz.lastLogin', 'email']]);
  });

  it('틀리면 두 칸을 빨갛게 + 비밀번호 칸 아래 문구, 2단계가 켜져 있으면 6자리가 차면 바로 확인 → 복구 코드로도', async () => {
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
    expect(await screen.findByText('이메일 혹은 비밀번호가 일치하지 않습니다.')).toBeTruthy();
    expect(screen.getByLabelText(/^이메일/).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText(/^비밀번호/).getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: '2단계 인증' })).toBeTruthy();
    // 6칸 입력(붙여넣기처럼 한 번에) → 확인을 누르지 않아도 보낸다
    fireEvent.change(screen.getByLabelText('인증 코드 1번째 자리'), { target: { value: '123456' } });
    expect((await screen.findByRole('alert')).textContent).toContain('인증 코드가 맞지 않습니다');
    expect(screen.getByLabelText('인증 코드 6번째 자리').getAttribute('aria-invalid')).toBe('true');
    expect(api.calls.filter((c) => c.key === 'POST /v1/auth/login/mfa')[0]!.body).toEqual({ mfaToken: 'm1', code: '123456' });
    fireEvent.click(screen.getByRole('button', { name: '복구 코드 사용' }));
    type(/^복구 코드/, 'abcd-efgh');
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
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
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(screen.getByText('B 지점 · 설계사')).toBeTruthy();
  });
});

describe('인증 화면 시안(A01·A02·A19)', () => {
  it('비밀번호 보기 전환: 누르면 글자가 보이고 다시 누르면 가린다', () => {
    renderApp('/login');
    const pw = screen.getByLabelText(/^비밀번호/) as HTMLInputElement;
    const toggle = screen.getByRole('button', { name: '입력한 비밀번호 보기' });
    expect(pw.type).toBe('password');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(pw.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(pw.type).toBe('password');
  });

  it('아이디/비밀번호 찾기: 아이디는 가입한 이메일이라고 안내하고 재설정으로 잇는다, 뒤로 가기는 로그인', () => {
    renderApp('/login');
    fireEvent.click(screen.getByRole('link', { name: '아이디/비밀번호 찾기' }));
    expect(screen.getByRole('heading', { name: '아이디/비밀번호 찾기' })).toBeTruthy();
    expect(screen.getByText(/아이디는 가입할 때 쓴 이메일 주소예요/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '재설정 링크 받기' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '로그인으로' }));
    expect(screen.getByRole('heading', { name: 'YUZU 로그인' })).toBeTruthy();
  });

  it('2단계 인증의 뒤로 가기는 처음 화면으로, 6자리 전에는 확인을 누를 수 없다', async () => {
    fakeApi({ 'POST /v1/auth/login': () => [200, { mfaRequired: true, mfaToken: 'm1' }] });
    renderApp('/login');
    type(/^이메일/, 'p@x.com');
    type(/^비밀번호/, 'pw');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: '2단계 인증' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('인증 코드 1번째 자리'), { target: { value: '12' } });
    expect((screen.getByRole('button', { name: '확인' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '처음으로' }));
    expect(screen.getByRole('heading', { name: 'YUZU 로그인' })).toBeTruthy();
  });

  it('가입 첫 단계: 고르기 카드, 뒤로 가기·"이미 계정이 있나요?"는 로그인으로, 다음 단계부터 뒤로 가기는 이전 단계', () => {
    renderApp('/signup');
    expect(screen.getByRole('heading', { name: '어떻게 시작할까요?' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: '어떻게 시작할까요?' })).toBeTruthy();
    // 카드의 설명은 이름이 아니라 설명으로 읽힌다
    const solo = screen.getByRole('radio', { name: '개인으로 시작' });
    expect(solo.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByRole('link', { name: '로그인' })).toBeTruthy();
    fireEvent.click(solo);
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { name: '계정 정보' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: '로그인' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '이전 단계' }));
    expect(screen.getByRole('heading', { name: '어떻게 시작할까요?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '로그인으로' }));
    expect(screen.getByRole('heading', { name: 'YUZU 로그인' })).toBeTruthy();
  });
});

describe('가입·재설정·초대·로그아웃', () => {
  it('개인 가입(단계): 방법 → 계정(12자 미만·불일치면 다음 비활성) → 확인 → 가입 후 바로 내 조직으로', async () => {
    const api = fakeApi({
      'POST /v1/auth/signup': () => [201, { userId: 'u', tenantId: T1 }],
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer a1' ? ME(T1) : ME(null)],
      'POST /v1/me/active-tenant': () => [200, { accessToken: 'a1', expiresIn: 900 }],
    });
    renderApp('/signup');
    expect(screen.getByText('1/3 단계')).toBeTruthy();
    const next = () => screen.getByRole('button', { name: '다음' }) as HTMLButtonElement;
    expect(next().disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /개인으로 시작/ }));
    fireEvent.click(next());
    expect(await screen.findByRole('heading', { name: '계정 정보' })).toBeTruthy();
    type('이름 (필수)', '김설계');
    type('이메일 (필수)', 'p@x.com');
    type(/^비밀번호 \(필수\)/, 'short');
    expect(screen.getByText('12자 이상으로 정해 주세요.')).toBeTruthy();
    expect(next().disabled).toBe(true);
    type(/^비밀번호 \(필수\)/, 'correct horse battery');
    type('비밀번호 확인 (필수)', 'correct horse battery');
    fireEvent.click(next());
    expect(await screen.findByText('p@x.com')).toBeTruthy(); // 확인 단계에 모은 값
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/signup')!.body).toEqual({ name: '김설계', email: 'p@x.com', password: 'correct horse battery' });
  });

  it('가입은 됐는데 로그인이 실패하면 다시 누를 때 로그인만 하고, 그동안 입력은 고칠 수 없다', async () => {
    let logins = 0;
    const api = fakeApi({
      'POST /v1/auth/signup': () => [201, { userId: 'u', tenantId: T1 }],
      'POST /v1/auth/login': () =>
        ++logins === 1 ? err('unavailable', '잠시 후 다시 시도해 주세요.', 503) : [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer a1' ? ME(T1) : ME(null)],
      'POST /v1/me/active-tenant': () => [200, { accessToken: 'a1', expiresIn: 900 }],
    });
    renderApp('/signup', { from: '/' }); // 보호된 화면에서 밀려온 것(from='/')은 초대 가입이 아니다
    fireEvent.click(screen.getByRole('radio', { name: /개인으로 시작/ }));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    type('이름 (필수)', '김설계');
    type('이메일 (필수)', 'p@x.com');
    type(/^비밀번호 \(필수\)/, 'correct horse battery');
    type('비밀번호 확인 (필수)', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByRole('button', { name: '가입하기' }));
    expect(await screen.findByText('잠시 후 다시 시도해 주세요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '이메일 수정하기' }));
    expect(screen.queryByRole('heading', { name: '계정 정보' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/auth/signup')).toHaveLength(1);
  });

  it('조직 선택의 새로 고침: access 가 만료됐으면 refresh 로 새로 받아 승인된 조직을 보여 준다', async () => {
    const joined = [{ tenantId: T1, tenantName: '가나 지점', kind: 'org', role: 'planner' as const }];
    signedIn(ME(null, []));
    fakeApi({
      'GET /v1/me/join-requests': () => [200, { requests: [] }], // 그 사이 승인돼 목록이 비어도 버튼은 남는다
      'GET /v1/me': (_b, i) =>
        new Headers(i.headers).get('authorization') === 'Bearer fresh' ? [200, ME(null, joined)] : err('token_expired', '만료', 401),
      'POST /v1/auth/refresh': () => [200, { accessToken: 'fresh', expiresIn: 900,userId:ME(null).user.id,activeTenantId:null }],
    });
    renderApp('/select-tenant');
    fireEvent.click(await screen.findByRole('button', { name: '승인 여부 새로 고침' }));
    expect(await screen.findByRole('button', { name: '가나 지점 · 설계사' })).toBeTruthy();
  });

  const fillAccount = (name = '박대표') => {
    type('이름 (필수)', name);
    type('이메일 (필수)', 'b@x.com');
    type(/^비밀번호 \(필수\)/, 'correct horse battery');
    type('비밀번호 확인 (필수)', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
  };

  it('조직 만들기: 조직 이름 → 계정 → 확인(수정하기로 돌아가도 입력 유지) → 완료 화면에 코드·링크 → 시작하기', async () => {
    const api = fakeApi({
      'POST /v1/auth/signup/org': () => [201, { userId: 'u', tenantId: T1, joinCode: 'ABCD2345' }],
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer a1' ? ME(T1) : ME(null)],
      'POST /v1/me/active-tenant': () => [200, { accessToken: 'a1', expiresIn: 900 }],
    });
    renderApp('/signup');
    fireEvent.click(screen.getByRole('radio', { name: /조직 만들기/ }));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByText('2/4 단계')).toBeTruthy(); // 진행 표시는 완료 화면을 세지 않는다
    type('조직 이름 (필수)', '가나 지점');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fillAccount();
    expect(await screen.findByText('가나 지점')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '조직 이름 수정하기' }));
    expect((screen.getByLabelText('조직 이름 (필수)') as HTMLInputElement).value).toBe('가나 지점');
    type('조직 이름 (필수)', '가나다 지점');
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(screen.getByRole('button', { name: '다음' })); // 계정은 그대로 채워져 있다
    fireEvent.click(await screen.findByRole('button', { name: '가입하기' }));
    expect(await screen.findByRole('heading', { name: '회원가입이 완료됐어요.' })).toBeTruthy();
    expect((screen.getByLabelText('조직 코드') as HTMLInputElement).value).toBe('ABCD-2345');
    expect((screen.getByLabelText('가입 링크') as HTMLInputElement).value).toMatch(/\/join\?code=ABCD-2345$/);
    expect(screen.getByRole('button', { name: '코드 복사' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: '가입 단계' })).toBeNull();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/signup/org')!.body).toEqual({
      name: '박대표',
      email: 'b@x.com',
      password: 'correct horse battery',
      orgName: '가나다 지점',
    });
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
  });

  it('가입 링크로 참여: 코드·팀이 채워져 확인되고, 이미 쓰는 이메일이면 계정 단계로 돌아간다 → 승인 대기 안내', async () => {
    const TEAM = '44444444-4444-4444-8444-444444444444';
    let n = 0;
    const api = fakeApi({
      'GET /v1/join/ABCD2345': () => [200, { tenantName: '가나 지점', teams: [{ id: TEAM, name: '1팀' }] }],
      [`GET /v1/join/ABCD2345/members?teamId=${TEAM}`]: () => [200, { members: [{ userId: 'u1', name: '이팀장' }] }],
      'POST /v1/auth/signup/join': () =>
        n++ === 0 ? err('email_taken', '이미 가입된 이메일입니다.', 409) : [201, { userId: 'u', tenantId: T1 }],
      'POST /v1/auth/login': () => [200, { accessToken: 'a0', expiresIn: 900 }],
      'GET /v1/me': () => [200, ME(null, [])],
      'GET /v1/me/join-requests': () => [200, { requests: [{ tenantId: T1, tenantName: '가나 지점', teamName: '1팀', requestedAt: '2026-12-09' }] }],
    });
    renderApp(`/join?code=abcd-2345&team=${TEAM}`);
    expect(screen.getByText('1/3 단계')).toBeTruthy();
    expect(await screen.findByText(/에 참여를 신청합니다/)).toBeTruthy();
    expect((screen.getByLabelText('팀') as HTMLSelectElement).value).toBe(TEAM);
    await screen.findByRole('option', { name: '이팀장' }); // 상위자 후보(그 팀 구성원 이름만)
    fireEvent.change(screen.getByLabelText('상위자(선택)'), { target: { value: 'u1' } });
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fillAccount('최설계');
    fireEvent.click(await screen.findByRole('button', { name: '가입하기' }));
    expect((await screen.findByRole('alert')).textContent).toContain('이미 가입된 이메일입니다.');
    expect(screen.getByRole('heading', { name: '계정 정보' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByRole('button', { name: '가입하기' }));
    expect((await screen.findByRole('status')).textContent).toContain('승인하면');
    expect(api.calls.filter((c) => c.key === 'POST /v1/auth/signup/join').at(-1)!.body).toEqual({
      name: '최설계',
      email: 'b@x.com',
      password: 'correct horse battery',
      code: 'ABCD2345',
      teamId: TEAM,
      parentUserId: 'u1',
    });
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
    expect(await screen.findByText(/가나 지점 · 1팀 — 대표자·팀장의 승인을 기다리고 있습니다/)).toBeTruthy();
  });

  it('이미 로그인한 사람이 가입 링크를 열면 코드 확인 → 참여 신청만', async () => {
    signedIn(ME(null, []));
    const api = fakeApi({
      'GET /v1/join/ABCD2345': () => [200, { tenantName: '가나 지점', teams: [] }],
      'GET /v1/join/ABCD2345/members': () => [200, { members: [] }],
      'POST /v1/me/join-requests': () => [201, { tenantId: T1 }],
    });
    renderApp('/join?code=ABCD-2345');
    expect(await screen.findByText(/에 참여를 신청합니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '참여 신청' }));
    expect((await screen.findByRole('status')).textContent).toContain('가나 지점에 참여를 신청했습니다');
    expect(api.calls.find((c) => c.key === 'POST /v1/me/join-requests')!.body).toEqual({
      code: 'ABCD2345',
      teamId: null,
      parentUserId: null,
    });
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
    expect(screen.getByRole('heading', { name: 'YUZU 로그인' })).toBeTruthy();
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
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: '다음' })); // 초대에서 왔으면 계정 → 확인 두 단계
    fireEvent.click(await screen.findByRole('button', { name: '가입하기' }));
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
    // 로그아웃은 오른쪽 위 프로필 메뉴 안에 있다
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }));
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(await screen.findByRole('heading', { name: 'YUZU 로그인' })).toBeTruthy();
    expect(api.calls.map((c) => c.key).filter(notOAuth)).toEqual(['POST /v1/auth/logout']);
    expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
    type(/^이메일/, 'p@x.com');
    type(/^비밀번호/, 'pw');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
  });
});

describe('refresh', () => {
  it('동시에 여러 번 불러도 서버 refresh는 한 번(1회용 회전·재사용 감지 보호), 실패하면 세션 비움', async () => {
    signedIn();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const api = fakeApi({ 'POST /v1/auth/refresh': async () => (await gate, [200, { accessToken: 'n1', expiresIn: 900,userId:ME(T1).user.id,activeTenantId:T1 }]) });
    const all = Promise.all([refreshAccessToken(), refreshAccessToken(), refreshAccessToken()]);
    release();
    expect(await all).toEqual(['n1', 'n1', 'n1']);
    expect(api.calls).toHaveLength(1);
    fakeApi({ 'POST /v1/auth/refresh': () => err('session_revoked', 'x') });
    expect(await refreshAccessToken()).toBeNull();
    await waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
  });
});
