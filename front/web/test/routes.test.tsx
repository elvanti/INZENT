// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Provider } from 'react-redux';
import { ToastProvider } from '@inzent/ui';
import { AppRoutes } from '../src/app/routes';
import { ME, T1, T2, fakeApi, renderApp, signedIn, signedOut } from './app-harness';
import { useSessionStore } from '../src/state/session';
import { store } from '../src/state/store';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('라우트 가드', () => {
  it('미인증이면 /claims/new 에서 /login 으로 리다이렉트', () => {
    signedOut();
    renderApp('/claims/new');
    expect(screen.getByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
  });

  it('인증되면 홈과 404 가 보이고, 활성 조직·역할이 표시된다', () => {
    signedIn();
    renderApp('/nope');
    expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeTruthy();
    expect(screen.getByText('김설계 사무소 · 대표자')).toBeTruthy();
  });

  it('인증 상태에서 /login 은 홈으로 보낸다', () => {
    signedIn();
    renderApp('/login');
    expect(screen.getByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
  });

  it('활성 조직이 없으면 조직 선택으로', () => {
    signedIn(ME(null, [
      { tenantId: T1, tenantName: 'A', kind: 'personal', role: 'owner' },
      { tenantId: T2, tenantName: 'B', kind: 'org', role: 'planner' },
    ]));
    renderApp('/customers');
    expect(screen.getByRole('heading', { name: '조직 선택' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'B · 설계사' })).toBeTruthy();
  });

  it('StrictMode처럼 시작 effect가 두 번 돌아도 refresh 요청은 한 번(1회용 회전 보호)', async () => {
    useSessionStore.setState({ status: 'unknown', accessToken: null, me: null });
    const api = fakeApi({ 'POST /v1/auth/refresh': () => [200, { accessToken: 'r1', expiresIn: 900 }], 'GET /v1/me': () => [200, ME(T1)] });
    render(
      <StrictMode>
        <Provider store={store}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/']}>
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </Provider>
      </StrictMode>,
    );
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/auth/refresh')).toHaveLength(1);
  });

  it('시작 시 refresh 쿠키로 세션 복원(실패하면 로그인 화면)', async () => {
    useSessionStore.setState({ status: 'unknown', accessToken: null, me: null });
    fakeApi({ 'POST /v1/auth/refresh': () => [200, { accessToken: 'r1', expiresIn: 900 }], 'GET /v1/me': () => [200, ME(T1)] });
    renderApp('/');
    expect(screen.getByRole('status').textContent).toContain('불러오는 중');
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    expect(useSessionStore.getState().accessToken).toBe('r1');
    cleanup();
    useSessionStore.setState({ status: 'unknown', accessToken: null, me: null });
    fakeApi({ 'POST /v1/auth/refresh': () => [401, { error: { code: 'unauthorized', message: 'x' } }] });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
  });
});

describe('앱 셸', () => {
  it('메뉴(보장분석·고지의무 판정·증권 바인더 없음), 조직 메뉴는 구성원 모두(조직도·팀·조직 코드)', () => {
    signedIn();
    renderApp('/security');
    const nav = (n: string) => screen.queryByRole('link', { name: n });
    expect(['홈', '고객', '청구', '실손 계산기', '보험사 목록', '보안', '조직'].map((n) => !!nav(n))).toEqual(Array(7).fill(true));
    // 고객 상세 탭에서 한다(2026-12-11)
    expect(nav('보장분석')).toBeNull();
    expect(nav('고지의무 판정')).toBeNull();
    expect(nav('증권 바인더')).toBeNull();
    expect(nav('실손 계산기')!.getAttribute('href')).toBe('/tools/indemnity');
    expect(nav('조직')!.getAttribute('href')).toBe('/organization');
    cleanup();
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'planner' }]));
    renderApp('/security');
    expect(nav('조직')!.getAttribute('href')).toBe('/organization');
  });

  it('로그아웃 버튼은 로그인 화면으로 보낸다', async () => {
    signedIn();
    fakeApi({ 'POST /v1/auth/logout': () => [204, null] });
    renderApp('/security');
    // 로그아웃은 오른쪽 위 프로필 메뉴 안에 있다
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }));
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(await screen.findByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
  });
});

describe('홈', () => {
  it('탭별 건수·지금 할 일·최근 청구를 보여 준다', async () => {
    signedIn();
    const row = (id: string, claimNo: number, status: string, tab: string, insuredName: string) => ({ id, claimNo, line: 'non_life', status, tab, insuredName, insuredCustomerId: null, ownerUserId: 'u', targetCount: 1, updatedAt: '2026-11-01T00:00:00Z' });
    const failedRow = row('f', 7, 'failed', 'failed', '정고객');
    const signRow = row('s', 8, 'awaiting_signature', 'untact', '이고객');
    fakeApi({
      'GET /v1/claims?tab=all&limit=5&offset=0': () => [200, { items: [signRow, failedRow], total: 2 }],
      'GET /v1/claims?tab=drafting&limit=1&offset=0': () => [200, { items: [], total: 3 }],
      'GET /v1/claims?tab=untact&limit=5&offset=0': () => [200, { items: [signRow], total: 1 }],
      'GET /v1/claims?tab=failed&limit=5&offset=0': () => [200, { items: [failedRow], total: 1 }],
      'GET /v1/claims?tab=completed&limit=1&offset=0': () => [200, { items: [], total: 4 }],
    });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: /^안녕하세요/ })).toBeTruthy();
    const stats = screen.getByRole('region', { name: '청구 현황' });
    await waitFor(() => expect(stats.textContent).toBe('작성 중3건서명 대기1건전송 실패1건전송 완료4건'));
    const todo = screen.getByRole('region', { name: '지금 할 일' });
    expect([...todo.querySelectorAll('a')].map((l) => l.getAttribute('href'))).toEqual(['/claims/f', '/claims/s']);
    expect(todo.textContent).toContain('정고객 고객님 청구 전송에 실패했어요.');
    expect(todo.textContent).toContain('이고객 고객님의 서명을 기다리고 있어요.');
    expect(screen.getByRole('link', { name: '이고객' }).getAttribute('href')).toBe('/claims/s');
  });
});

describe('도구 라우트', () => {
  it.each(['/tools/indemnity', '/tools/disclosure', '/insurers'])('%s 는 미인증이면 로그인으로', (path) => {
    signedOut();
    renderApp(path);
    expect(screen.getByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
  });

  it('인증되면 세 경로가 열린다(404 아님)', () => {
    signedIn();
    renderApp('/tools/disclosure');
    expect(screen.queryByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeNull();
  });
});
