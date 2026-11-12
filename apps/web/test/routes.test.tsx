// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from '../src/app/routes';
import { useSessionStore } from '../src/state/session';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );

beforeEach(() => useSessionStore.setState({ accessToken: null, devLoggedIn: false }));
afterEach(cleanup);

describe('라우트 가드', () => {
  it('미인증이면 /claims/new 에서 /login 으로 리다이렉트', () => {
    renderAt('/claims/new');
    expect(screen.getByRole('heading', { name: 'bozone 로그인' })).toBeTruthy();
  });

  it('인증되면 홈과 404 가 보인다', () => {
    useSessionStore.setState({ devLoggedIn: true });
    renderAt('/nope');
    expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeTruthy();
  });

  it('인증 상태에서 /login 은 홈으로 보낸다', () => {
    useSessionStore.setState({ devLoggedIn: true });
    renderAt('/login');
    expect(screen.getByRole('heading', { name: '홈' })).toBeTruthy();
  });
});
