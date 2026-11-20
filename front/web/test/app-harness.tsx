// 웹 테스트 공용: 로그인된 세션 상태, 앱 렌더(ToastProvider + MemoryRouter), 가짜 API(fetch 대체).
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@bozone/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../src/app/queryClient';
import { StepUpProvider } from '../src/features/security/StepUp';
import { vi } from 'vitest';
import { AppRoutes } from '../src/app/routes';
import type { Me, Membership } from '../src/platform/api/auth';
import { useSessionStore } from '../src/state/session';

// jsdom 보충: Radix(체크박스 등)가 쓰는 ResizeObserver·포인터 캡처
class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as Record<string, unknown>).ResizeObserver ??= RO;
if (typeof Element !== 'undefined') {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
}

export const T1 = '11111111-1111-4111-8111-111111111111';
export const T2 = '22222222-2222-4222-8222-222222222222';
export const ME = (active: string | null, memberships: Membership[] = [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'owner' }]): Me => ({
  user: { id: '33333333-3333-4333-8333-333333333333', email: 'p@x.com', name: '김설계' },
  activeTenantId: active,
  memberships,
  security: { totpEnabled: false, keySetupDoneAt: null, sessionDeviceId: null, mfaAt: null },
});

export function signedIn(me: Me = ME(T1)) {
  useSessionStore.setState({ status: 'authenticated', accessToken: 'tok', me });
}
export function signedOut() {
  useSessionStore.setState({ status: 'anonymous', accessToken: null, me: null });
}

export function renderApp(path: string) {
  return render(
    <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <StepUpProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </StepUpProvider>
    </ToastProvider>
    </QueryClientProvider>,
  );
}

type Handler = (body: unknown, init: RequestInit) => [number, unknown] | Promise<[number, unknown]>;
/** 경로·메서드별 응답을 주는 가짜 fetch. 호출 기록은 calls에 */
export function fakeApi(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown; auth: string | null }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    const key = `${init.method ?? 'GET'} ${path}`;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body, auth: new Headers(init.headers).get('authorization') });
    const h = routes[key];
    if (!h) return new Response(JSON.stringify({ error: { code: 'not_found', message: `없음 ${key}` } }), { status: 404 });
    const [status, out] = await h(body, init);
    return new Response(out === null ? null : JSON.stringify(out), { status });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}
