// R47 front 데이터 계층: reauth baseQuery(①②), store 상태·영속화 금지(③), 호환 훅(state/session.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseQueryApi } from '@reduxjs/toolkit/query';
import { NO_REAUTH, createReauthBaseQuery } from '../src/platform/api/baseQuery';
import { baseApi } from '../src/platform/api/baseApi';
import { refreshAccessToken } from '../src/platform/api';
import { refreshRetry } from '../src/platform/api/refresh';
import { sessionActions } from '../src/state/sessionSlice';
import { makeStore, store as appStore } from '../src/state/store';
import { useSessionStore } from '../src/state/session';
import type { Me } from '../src/platform/api/auth';

const ME: Me = {
  user: { id: 'u1', email: 'p@x.com', name: '김설계' },
  activeTenantId: 't1',
  memberships: [{ tenantId: 't1', tenantName: '사무소', kind: 'personal', role: 'owner' }],
  security: { totpEnabled: false, keySetupDoneAt: null, sessionDeviceId: null, mfaAt: null },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const tick = () => new Promise((r) => setTimeout(r, 5));

/** refresh(auth.ts 독립 fetch, 전역 fetch)를 가짜로. 응답 전에 잠깐 기다려 동시 401이 겹치게 한다 */
function stubRefresh(result: [number, unknown]) {
  const fn = vi.fn(async (url: string | URL | Request) => {
    expect(String(url)).toBe('/v1/auth/refresh');
    await tick();
    return json(...result);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

/** 'new' 토큰이면 200, 아니면 401(본문 code는 err401)을 주는 API 서버. 요청마다 보낸 토큰을 기록. onOld: 401 응답 직전 훅 */
function fakeServer(err401: string, onOld?: () => void) {
  const seen: (string | null)[] = [];
  const fetchFn = vi.fn(async (req: Request) => {
    expect(req.credentials).toBe('include');
    const auth = req.headers.get('authorization');
    seen.push(auth);
    await tick();
    if (auth === 'Bearer new') return json(200, { ok: req.url });
    onOld?.();
    return json(401, { error: { code: err401 } });
  });
  return { seen, fetchFn };
}

type SetupOpts = { store?: ReturnType<typeof makeStore>; endpoint?: string; err401?: string; onOld?: () => void };
function setup(token: string | null, { store = makeStore({ devTools: false }), endpoint = 'x', err401 = 'unauthorized', onOld }: SetupOpts = {}) {
  if (token) store.dispatch(sessionActions.setSession({ accessToken: token, me: ME }));
  const { seen, fetchFn } = fakeServer(err401, onOld);
  const bq = createReauthBaseQuery({ baseUrl: 'http://api', fetchFn: fetchFn as unknown as typeof fetch });
  const api = {
    getState: store.getState,
    dispatch: store.dispatch,
    signal: new AbortController().signal,
    abort: () => undefined,
    extra: undefined,
    endpoint,
    type: 'query',
  } as unknown as BaseQueryApi;
  const call = (path: string) => bq(path, api, {});
  return { store, seen, fetchFn, call };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reauth baseQuery', () => {
  it('① 동시 401 N건에서 refresh는 1회, 모두 새 토큰으로 1회씩 재시도해 성공한다', async () => {
    const refresh = stubRefresh([200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const { store, seen, fetchFn, call } = setup('old');
    const results = await Promise.all([call('/v1/a'), call('/v1/b'), call('/v1/c')]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.data)).toEqual([{ ok: 'http://api/v1/a' }, { ok: 'http://api/v1/b' }, { ok: 'http://api/v1/c' }]);
    expect(fetchFn).toHaveBeenCalledTimes(6);
    expect(seen.filter((a) => a === 'Bearer old')).toHaveLength(3);
    expect(seen.filter((a) => a === 'Bearer new')).toHaveLength(3);
    expect(store.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'new' });
  });

  it('① 기존 api 클라이언트의 refresh와 진행 중 호출을 공유한다(합쳐서 1회)', async () => {
    const refresh = stubRefresh([200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    // 앱에는 store가 하나다(기존 api 클라이언트는 그 싱글턴을 쓴다)
    const { call } = setup('old', { store: appStore });
    const [r] = await Promise.all([call('/v1/a'), refreshAccessToken()]);
    expect(r.data).toEqual({ ok: 'http://api/v1/a' });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('② refresh 실패면 세션을 clear하고 재시도하지 않으며 401을 그대로 돌려준다', async () => {
    const refresh = stubRefresh([401, { error: { code: 'unauthorized' } }]);
    const { store, fetchFn, call } = setup('old');
    const r = await call('/v1/a');
    expect(r.error).toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.getState().session).toMatchObject({ status: 'anonymous', accessToken: null, me: null });
  });

  it('재시도도 401이면 오류, 추가 재시도 없음', async () => {
    stubRefresh([200, { accessToken: 'still-bad', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const { fetchFn, call } = setup('old');
    const r = await call('/v1/a');
    expect(r.error).toMatchObject({ status: 401 });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('틀린 비밀번호(invalid_credentials 401)는 refresh·재시도를 부르지 않는다', async () => {
    const refresh = stubRefresh([200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const { fetchFn, call } = setup('old', { endpoint: 'login', err401: 'invalid_credentials' });
    expect((await call('/v1/auth/login')).error).toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("reauth는 'unauthorized' 코드에서만, NO_REAUTH 엔드포인트는 그 코드여도 하지 않는다", async () => {
    const refresh = stubRefresh([200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    expect((await setup('old', { err401: 'invalid_code' }).call('/v1/a')).error).toMatchObject({ status: 401 });
    for (const endpoint of ['login', 'totpStepUp', 'switchTenant', 'useDevice']) {
      const { fetchFn, call } = setup('old', { endpoint });
      expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    }
    expect(refresh).not.toHaveBeenCalled();
    expect([...NO_REAUTH]).toEqual(expect.arrayContaining(['signup', 'loginMfa', 'logout', 'passwordResetConfirm', 'acceptInvitation', 'registerFirstDevice']));
  });

  it('요청 뒤 다른 요청이 이미 토큰을 바꿨으면 refresh 없이 새 토큰으로 재시도한다', async () => {
    const refresh = stubRefresh([200, { accessToken: 'other', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const store = makeStore({ devTools: false });
    const { seen, call } = setup('old', { store, onOld: () => store.dispatch(sessionActions.setAccessToken('new')) });
    expect((await call('/v1/a')).data).toEqual({ ok: 'http://api/v1/a' });
    expect(refresh).not.toHaveBeenCalled();
    expect(seen).toEqual(['Bearer old', 'Bearer new']);
  });

  it('요청 뒤 세션이 끝났으면(로그아웃) refresh하지 않고 401을 돌려준다', async () => {
    const refresh = stubRefresh([200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const store = makeStore({ devTools: false });
    const { fetchFn, call } = setup('old', { store, onOld: () => store.dispatch(sessionActions.clear('logout')) });
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('로그아웃 뒤 늦게 끝난 refresh는 토큰을 되살리지 않는다(setAccessToken은 anonymous면 무시)', () => {
    const store = makeStore({ devTools: false });
    store.dispatch(sessionActions.clear('logout'));
    store.dispatch(sessionActions.setAccessToken('late'));
    expect(store.getState().session).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('토큰이 없으면 Authorization 헤더를 붙이지 않는다', async () => {
    stubRefresh([401, {}]);
    const { seen, call } = setup(null);
    await call('/v1/a');
    expect(seen[0]).toBeNull();
  });
});

/** refresh 응답을 차례로(마지막 것은 반복). Error면 네트워크 오류(fetch reject) */
function stubRefreshSeq(...results: ([number, unknown] | Error)[]) {
  let i = 0;
  const fn = vi.fn(async (url: string | URL | Request) => {
    expect(String(url)).toBe('/v1/auth/refresh');
    await tick();
    const r = results[Math.min(i++, results.length - 1)]!;
    if (r instanceof Error) throw r;
    return json(...r);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('refresh 실패 구분·재시도 주체 확인(R47 반박 검토 M1·L1·L2)', () => {
  const defaultDelay = refreshRetry.delayMs;
  afterEach(() => {
    refreshRetry.delayMs = defaultDelay;
  });
  const superseded: [number, unknown] = [409, { error: { code: 'refresh_superseded' } }];

  it('M1 409 지연 기본값은 300~1000ms', () => {
    for (let i = 0; i < 50; i++) {
      const d = defaultDelay();
      expect(d).toBeGreaterThanOrEqual(300);
      expect(d).toBeLessThanOrEqual(1000);
    }
  });

  it('M1 409 refresh_superseded면 지연 뒤 1회 다시 refresh해 성공하고 세션을 유지한다', async () => {
    const delay = vi.fn(() => 0);
    refreshRetry.delayMs = delay;
    const refresh = stubRefreshSeq(superseded, [200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const { store, seen, call } = setup('old');
    expect((await call('/v1/a')).data).toEqual({ ok: 'http://api/v1/a' });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['Bearer old', 'Bearer new']);
    expect(store.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'new' });
  });

  it('M1 재시도 뒤에도 409면 재시도는 1회로 끝내고 세션을 clear한다', async () => {
    refreshRetry.delayMs = () => 0;
    const refresh = stubRefreshSeq(superseded, superseded);
    const { store, fetchFn, call } = setup('old');
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.getState().session).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('M1 네트워크 오류면 세션을 clear하지 않고 이번 요청만 401로 실패한다', async () => {
    const refresh = stubRefreshSeq(new TypeError('Failed to fetch'));
    const { store, fetchFn, call } = setup('old');
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'old', me: ME });
  });

  it('L1 401과 재시도 사이 활성 조직이 바뀌면 새 조직 토큰으로 재시도하지 않고 원래 401을 돌려준다', async () => {
    const refresh = stubRefreshSeq([200, { accessToken: 'other', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }]);
    const store = makeStore({ devTools: false });
    const toT2 = () => store.dispatch(sessionActions.setSession({ accessToken: 'new', me: { ...ME, activeTenantId: 't2' } }));
    const { seen, fetchFn, call } = setup('old', { store, onOld: toT2 });
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['Bearer old']);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('L2 토큰 없이 보낸 요청의 401은 refresh·clear를 부르지 않는다', async () => {
    const refresh = stubRefreshSeq([401, { error: { code: 'unauthorized' } }]);
    const { store, fetchFn, call } = setup(null);
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.getState().session.status).toBe('unknown');
  });
});

describe('store 상태·영속화 금지(③)', () => {
  it('store에는 session과 api만 있고, session은 access 토큰 외 비밀 필드가 없다', () => {
    const s = makeStore({ devTools: false });
    s.dispatch(sessionActions.setSession({ accessToken: 't', me: ME }));
    expect(Object.keys(s.getState()).sort()).toEqual(['api', 'session']);
    expect(Object.keys(s.getState().session).sort()).toEqual(['accessToken', 'endedBy', 'me', 'status']);
  });

  it('영속화 코드·의존성이 없다(redux-persist·localStorage·sessionStorage)', () => {
    const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    expect(pkg).not.toMatch(/redux-persist/);
    for (const dir of ['../src/state/', '../src/platform/api/', '../src/app/']) {
      const base = new URL(dir, import.meta.url);
      for (const f of readdirSync(base)) {
        if (!/\.tsx?$/.test(f)) continue;
        const src = readFileSync(new URL(f, base), 'utf8');
        expect(src, `${dir}${f}`).not.toMatch(/redux-persist|localStorage|sessionStorage|indexedDB/);
      }
    }
  });
});

describe('세션 변경 시 서버 상태 캐시 비움(m2)', () => {
  const probeApi = baseApi.injectEndpoints({
    endpoints: (b) => ({ r47Probe: b.query<number, void>({ queryFn: () => ({ data: 1 }) }) }),
  });
  async function filled() {
    const store = makeStore({ devTools: false });
    store.dispatch(sessionActions.setSession({ accessToken: 'a', me: ME }));
    await store.dispatch(probeApi.endpoints.r47Probe.initiate());
    expect(Object.keys(store.getState().api.queries)).toHaveLength(1);
    return store;
  }
  const queries = (store: ReturnType<typeof makeStore>) => Object.keys(store.getState().api.queries).length;

  it('clear면 비운다', async () => {
    const store = await filled();
    store.dispatch(sessionActions.clear());
    expect(queries(store)).toBe(0);
  });

  it('다른 사용자·다른 활성 조직으로 setSession하면 비운다', async () => {
    let store = await filled();
    store.dispatch(sessionActions.setSession({ accessToken: 'b', me: { ...ME, user: { ...ME.user, id: 'u2' } } }));
    expect(queries(store)).toBe(0);
    store = await filled();
    store.dispatch(sessionActions.setSession({ accessToken: 'b', me: { ...ME, activeTenantId: 't2' } }));
    expect(queries(store)).toBe(0);
  });

  it('guard 갱신은 그 사이 조직을 바꿨으면 무시한다(같은 사용자여도)', async () => {
    const store = makeStore({ devTools: false });
    store.dispatch(sessionActions.setSession({ accessToken: 'a', me: { ...ME, activeTenantId: 't2' } }));
    store.dispatch(sessionActions.setSession({ accessToken: 'late', me: ME, guard: true }));
    expect(store.getState().session.accessToken).toBe('a');
    store.dispatch(sessionActions.setSession({ accessToken: 'ok', me: { ...ME, activeTenantId: 't2' }, guard: true }));
    expect(store.getState().session.accessToken).toBe('ok');
  });

  it('같은 사용자·같은 조직의 토큰 갱신·재설정은 유지한다', async () => {
    const store = await filled();
    store.dispatch(sessionActions.setAccessToken('b'));
    store.dispatch(sessionActions.setSession({ accessToken: 'c', me: ME }));
    expect(queries(store)).toBe(1);
  });
});

describe('호환 훅(state/session.ts)', () => {
  it('getState·setState·액션이 store의 sessionSlice를 읽고 쓴다', () => {
    useSessionStore.setState({ status: 'authenticated', accessToken: 'tok', me: ME });
    expect(appStore.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'tok', endedBy: null });
    expect(useSessionStore.getState()).toBe(useSessionStore.getState());
    useSessionStore.getState().setAccessToken('t2');
    expect(appStore.getState().session.accessToken).toBe('t2');
    useSessionStore.getState().clear('logout');
    expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null, me: null, endedBy: 'logout' });
  });
});

it.each([
  ['u1', 't2'],
  ['u2', 't1'],
  ['u1', null],
])('쿠키를 공유한 다른 탭에서 %s·%s로 바뀌면 쓰기 재시도 없이 이전 세션을 비운다', async (userId, activeTenantId) => {
  stubRefresh([200, { accessToken: 'new', expiresIn: 900, userId, activeTenantId }]);
  const { store, seen, call } = setup('old');
  expect((await call('/v1/customers')).error).toMatchObject({ status: 401 });
  expect(seen).toEqual(['Bearer old']);
  expect(store.getState().session).toMatchObject({ status: 'anonymous', accessToken: null, me: null });
});
