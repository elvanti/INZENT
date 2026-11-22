// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Provider } from 'react-redux';
import { ToastProvider } from '@bozone/ui';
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
    expect(screen.getByRole('heading', { name: 'bozone 로그인' })).toBeTruthy();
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
    expect(await screen.findByRole('heading', { name: 'bozone 로그인' })).toBeTruthy();
  });
});
