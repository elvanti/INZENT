// R47 검토 이월 L5·L6: sessionSlice.clear의 endedBy 유지, refresh 실패·재시도 경계 3건.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseQueryApi } from '@reduxjs/toolkit/query';
import { createReauthBaseQuery } from '../../src/platform/api/baseQuery';
import { refreshRetry } from '../../src/platform/api/refresh';
import type { Me } from '../../src/platform/api/auth';
import { sessionActions } from '../../src/state/sessionSlice';
import { makeStore } from '../../src/state/store';

const ME: Me = {
  user: { id: 'u1', email: 'p@x.com', name: '김설계' },
  activeTenantId: 't1',
  memberships: [{ tenantId: 't1', tenantName: '사무소', kind: 'personal', role: 'owner' }],
  security: { totpEnabled: false, keySetupDoneAt: null, sessionDeviceId: null, mfaAt: null },
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const tick = () => new Promise((r) => setTimeout(r, 5));

function setup(store = makeStore({ devTools: false })) {
  store.dispatch(sessionActions.setSession({ accessToken: 'old', me: ME }));
  const fetchFn = vi.fn(async (req: Request) => {
    await tick();
    return req.headers.get('authorization') === 'Bearer new'
      ? json(200, { ok: true })
      : json(401, { error: { code: 'unauthorized' } });
  });
  const bq = createReauthBaseQuery({ baseUrl: 'http://api', fetchFn: fetchFn as unknown as typeof fetch });
  const api = {
    getState: store.getState,
    dispatch: store.dispatch,
    signal: new AbortController().signal,
    abort: () => undefined,
    extra: undefined,
    endpoint: 'x',
    type: 'query',
  } as unknown as BaseQueryApi;
  return { store, fetchFn, call: (path: string) => bq(path, api, {}) };
}

const defaultDelay = refreshRetry.delayMs;
afterEach(() => {
  refreshRetry.delayMs = defaultDelay;
  vi.unstubAllGlobals();
});

describe('sessionSlice.clear (L5)', () => {
  it('이미 anonymous이고 이유가 없으면 endedBy를 유지한다(로그아웃 뒤 늦은 refresh 실패가 지우지 않게)', () => {
    const store = makeStore({ devTools: false });
    store.dispatch(sessionActions.setSession({ accessToken: 'a', me: ME }));
    store.dispatch(sessionActions.clear('logout'));
    store.dispatch(sessionActions.clear());
    expect(store.getState().session).toMatchObject({ status: 'anonymous', endedBy: 'logout' });
  });
  it('인증 중이거나 이유를 주면 그대로 바뀐다', () => {
    const store = makeStore({ devTools: false });
    store.dispatch(sessionActions.setSession({ accessToken: 'a', me: ME }));
    store.dispatch(sessionActions.clear());
    expect(store.getState().session).toMatchObject({ status: 'anonymous', endedBy: null });
    store.dispatch(sessionActions.clear('logout'));
    expect(store.getState().session.endedBy).toBe('logout');
  });
});

describe('refresh 경계 (L6)', () => {
  it('refresh가 502면 세션을 유지하고 이번 요청만 401로 실패한다', async () => {
    const refresh = vi.fn(async () => json(502, { error: { code: 'bad_gateway' } }));
    vi.stubGlobal('fetch', refresh);
    const { store, fetchFn, call } = setup();
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'old', me: ME });
  });

  it('409 재시도 대기 중에 합류한 동시 요청은 같은 refresh를 공유한다(합쳐서 refresh 2회)', async () => {
    refreshRetry.delayMs = () => 20;
    const answers = [json(409, { error: { code: 'refresh_superseded' } }), json(200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId })];
    const refresh = vi.fn(async () => answers.shift()!);
    vi.stubGlobal('fetch', refresh);
    const { store, call } = setup();
    const first = call('/v1/a');
    await new Promise((r) => setTimeout(r, 10)); // 첫 refresh가 409를 받고 지연 대기 중
    const second = call('/v1/b');
    const results = await Promise.all([first, second]);
    expect(results.map((r) => r.data)).toEqual([{ ok: true }, { ok: true }]);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(store.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'new' });
  });

  it('refresh하는 동안 활성 조직이 바뀌면 재시도하지 않는다', async () => {
    const store = makeStore({ devTools: false });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await tick();
        store.dispatch(sessionActions.setSession({ accessToken: 'other', me: { ...ME, activeTenantId: 't2' } }));
        return json(200, { accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId });
      }),
    );
    const { fetchFn, call } = setup(store);
    expect((await call('/v1/a')).error).toMatchObject({ status: 401 });
    expect(fetchFn).toHaveBeenCalledTimes(1); // 재시도 요청이 나가지 않았다
  });
});
