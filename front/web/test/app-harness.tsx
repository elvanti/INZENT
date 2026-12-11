// 웹 테스트 공용: 로그인된 세션 상태, 앱 렌더(ToastProvider + MemoryRouter), 가짜 API(fetch 대체).
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@inzent/ui';
import { Provider } from 'react-redux';
import { StepUpProvider } from '../src/features/security';
import { vi } from 'vitest';
import { AppRoutes } from '../src/app/routes';
import type { Me, Membership } from '../src/platform/api/auth';
import { baseApi } from '../src/platform/api/baseApi';
import { sessionActions } from '../src/state/sessionSlice';
import { store } from '../src/state/store';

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

// RTK Query(fetchBaseQuery)는 `new Request(url)`을 만들어 jsdom/Node에서 상대 URL('/v1/...')이 실패한다.
// 테스트에서만 상대 경로를 현재 오리진 기준으로 해석한다(브라우저는 원래 그렇게 동작한다).
const NativeRequest = globalThis.Request;
if (typeof location !== 'undefined' && !(NativeRequest as unknown as { patched?: boolean }).patched) {
  class OriginRequest extends NativeRequest {
    static patched = true;
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === 'string' && input.startsWith('/') ? new URL(input, location.origin).href : input, init);
    }
  }
  globalThis.Request = OriginRequest as typeof Request;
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
  store.dispatch(sessionActions.setSession({ accessToken: 'tok', me }));
}
export function signedOut() {
  store.dispatch(sessionActions.clear());
}

/** state: 라우터 위치 상태(예: { from } — 다른 화면에서 밀려온 경우) */
export function renderApp(path: string, state?: unknown) {
  store.dispatch(baseApi.util.resetApiState());
  return render(
    <Provider store={store}>
      <ToastProvider>
        <StepUpProvider>
          <MemoryRouter initialEntries={[state === undefined ? path : { pathname: path, state }]}>
            <AppRoutes />
          </MemoryRouter>
        </StepUpProvider>
      </ToastProvider>
    </Provider>,
  );
}

type Handler = (body: unknown, init: RequestInit) => [number, unknown] | Promise<[number, unknown]>;
/** 경로·메서드별 응답을 주는 가짜 fetch. 호출 기록은 calls에 */
export function fakeApi(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown; auth: string | null }[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    // fetch(url, init)(기존 클라이언트)와 fetch(new Request(...))(RTK Query) 둘 다 받는다
    const req = input instanceof Request ? input : null;
    const path = String(req ? req.url : input).replace(/^https?:\/\/[^/]+/, '');
    const method = req ? req.method : (init.method ?? 'GET');
    const key = `${method} ${path}`;
    const text = req ? (['GET', 'HEAD'].includes(method) ? undefined : await req.clone().text()) : init.body;
    const isJson = req ? (req.headers.get('content-type') ?? '').includes('json') : typeof init.body === 'string';
    const body = isJson && typeof text === 'string' && text ? JSON.parse(text) : undefined;
    calls.push({ key, body, auth: new Headers(req ? req.headers : init.headers).get('authorization') });
    // 핸들러에는 기존처럼 RequestInit 모양을 준다(바이너리 본문은 ArrayBuffer)
    const effInit: RequestInit = req
      ? { method, headers: req.headers, body: isJson || ['GET', 'HEAD'].includes(method) ? (text as string | undefined) : await req.clone().arrayBuffer() }
      : init;
    const h = routes[key];
    if (!h) return new Response(JSON.stringify({ error: { code: 'not_found', message: `없음 ${key}` } }), { status: 404 });
    const [status, out] = await h(body, effInit);
    // 바이너리 응답(파일 암호문·글꼴)은 Uint8Array를 그대로 돌려준다
    return new Response(out === null ? null : out instanceof Uint8Array ? out.slice() : JSON.stringify(out), { status });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}

// shadcn Sidebar의 use-mobile 이 jsdom 에 없는 matchMedia 를 쓴다
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}
