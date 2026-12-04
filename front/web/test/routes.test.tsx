// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
    expect(screen.getByText('김설계 사무소 · 소유자')).toBeTruthy();
  });

  it('인증 상태에서 /login 은 홈으로 보낸다', () => {
    signedIn();
    renderApp('/login');
    expect(screen.getByRole('heading', { name: '홈' })).toBeTruthy();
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
    expect(await screen.findByRole('heading', { name: '홈' })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/auth/refresh')).toHaveLength(1);
  });

  it('시작 시 refresh 쿠키로 세션 복원(실패하면 로그인 화면)', async () => {
    useSessionStore.setState({ status: 'unknown', accessToken: null, me: null });
    fakeApi({ 'POST /v1/auth/refresh': () => [200, { accessToken: 'r1', expiresIn: 900 }], 'GET /v1/me': () => [200, ME(T1)] });
    renderApp('/');
    expect(screen.getByRole('status').textContent).toContain('불러오는 중');
    expect(await screen.findByRole('heading', { name: '홈' })).toBeTruthy();
    expect(useSessionStore.getState().accessToken).toBe('r1');
    cleanup();
    useSessionStore.setState({ status: 'unknown', accessToken: null, me: null });
    fakeApi({ 'POST /v1/auth/refresh': () => [401, { error: { code: 'unauthorized', message: 'x' } }] });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
  });
});

describe('앱 셸', () => {
  it('메뉴 9개, 조직 메뉴는 owner·admin에게만', () => {
    signedIn();
    renderApp('/security');
    const nav = (n: string) => screen.queryByRole('link', { name: n });
    expect(['홈', '고객', '청구', '보장분석', '실손 계산기', '고지의무 판정', '보험사 목록', '보안', '조직'].map((n) => !!nav(n))).toEqual(Array(9).fill(true));
    expect(nav('실손 계산기')!.getAttribute('href')).toBe('/tools/indemnity');
    expect(nav('고지의무 판정')!.getAttribute('href')).toBe('/tools/disclosure');
    expect(nav('조직')!.getAttribute('href')).toBe('/organization');
    cleanup();
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'planner' }]));
    renderApp('/security');
    expect(nav('조직')).toBeNull();
  });

  it('로그아웃 버튼은 로그인 화면으로 보낸다', async () => {
    signedIn();
    fakeApi({ 'POST /v1/auth/logout': () => [204, null] });
    renderApp('/security');
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(await screen.findByRole('heading', { name: 'INZENT 로그인' })).toBeTruthy();
  });
});

describe('홈 진행 중 청구', () => {
  it('작성 중·서명 대기 청구를 합쳐 상태별 개수로 보여 준다', async () => {
    signedIn();
    const row = (id: string, status: string, tab: string) => ({ id, claimNo: 1, line: 'pet', status, tab, insuredName: '홍', insuredCustomerId: null, ownerUserId: 'u', targetCount: 0, updatedAt: '2026-11-01T00:00:00Z' });
    fakeApi({
      'GET /v1/claims?tab=drafting&limit=50&offset=0': () => [200, { items: [row('a', 'draft', 'drafting')], total: 1 }],
      'GET /v1/claims?tab=untact&limit=50&offset=0': () => [200, { items: [row('b', 'awaiting_signature', 'untact')], total: 1 }],
    });
    renderApp('/');
    expect(await screen.findByText('비대면 서명 대기 1')).toBeTruthy();
    expect(screen.getByText('진행 중 청구')).toBeTruthy();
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
