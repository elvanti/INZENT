// R39a: customers·claims의 RTK Query 이전 검증. 민감 응답 캐시 0(D-015), TanStack Query·zustand import 0, L3(NO_REAUTH URL 기준)·L4(/v1/public 격리).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseQueryApi } from '@reduxjs/toolkit/query';
import { generatedApi } from '../../src/platform/api/generated';
import { createReauthBaseQuery, NO_REAUTH_URL } from '../../src/platform/api/baseQuery';
import type { Me } from '../../src/platform/api/auth';
import { sessionActions } from '../../src/state/sessionSlice';
import { makeStore } from '../../src/state/store';
// 두 feature 모듈이 로드돼야 enhanceEndpoints(tags·keepUnusedDataFor)가 적용된다
import '../../src/features/claims';
import '../../src/features/customers';

const SRC = join(__dirname, '../../src');
const filesIn = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesIn(p) : [p];
  });
const read = (p: string) => readFileSync(p, 'utf8');

/** enhanceEndpoints 함수형으로 정의 객체를 엿본다(테스트 전용) */
function definitionOf(name: string): { keepUnusedDataFor?: number; providesTags?: unknown; invalidatesTags?: unknown } {
  let def: object | undefined;
  generatedApi.enhanceEndpoints({ endpoints: { [name]: (d: object) => void (def = d) } as never });
  return def as never;
}

describe('feature가 주입한 민감 엔드포인트·변경 엔드포인트', () => {
  it('listClaimsPage는 keepUnusedDataFor: 0', () => {
    expect(definitionOf('listClaimsPage').keepUnusedDataFor).toBe(0);
  });
  it('변경 엔드포인트는 tags로 무효화한다(invalidateQueries 대신)', () => {
    for (const n of ['createCustomer', 'updateCustomer', 'deleteCustomer', 'createClaim', 'updateClaim', 'recordConsent'])
      expect(definitionOf(n).invalidatesTags, n).toBeDefined();
    for (const n of ['listCustomers', 'getClaim', 'listPolicies']) expect(definitionOf(n).providesTags, n).toBeDefined();
  });
  it('고객 삭제는 고객 목록과 실적에 쓰는 계약 목록만 갱신하고 삭제한 상세는 다시 읽지 않는다', () => {
    expect(definitionOf('deleteCustomer').invalidatesTags).toEqual([
      { type: 'Customer', id: 'LIST' },
      { type: 'Policy', id: 'LIST' },
    ]);
  });
});

describe('정적 단언', () => {
  const targets = [
    ...filesIn(join(SRC, 'features/customers')),
    ...filesIn(join(SRC, 'features/claims')),
  ].filter((p) => /\.tsx?$/.test(p));
  // 라우트 파라미터만 넘기는 화면(*Page). 목록 화면(ClaimsPage·CustomersPage)은 화면 자체라 제외
  const routePages = ['claims/ClaimDetailPage', 'claims/ClaimEditPage', 'customers/CustomerDetailPage', 'customers/CustomerFormPage'].map(
    (n) => join(SRC, 'features', `${n}.tsx`),
  );

  it('customers·claims feature는 @tanstack/react-query·zustand·호환 세션 훅을 import하지 않는다', () => {
    expect(targets.length).toBeGreaterThan(15);
    for (const f of targets)
      expect(read(f), f).not.toMatch(/from ['"](@tanstack\/react-query|zustand|[./]+\/state\/session)['"]/);
  });

  it('라우트 화면(*Page)은 조합만 한다: 서버 호출·상태 훅 없이 화면 조각만 쓴다', () => {
    for (const f of routePages)
      expect(read(f), f).not.toMatch(/useState|useEffect|platform\/api|fetch\(/);
  });

  it('L4: /v1/public은 baseApi(생성물)에 들어오지 않고, sign feature는 baseApi·generated를 import하지 않는다', () => {
    expect(read(join(SRC, 'platform/api/generated.ts'))).not.toContain('/v1/public');
    for (const f of filesIn(join(SRC, 'features/sign')).filter((p) => /\.tsx?$/.test(p)))
      expect(read(f), f).not.toMatch(/baseApi|platform\/api\/generated|react-redux/);
  });
});

describe('L3: reauth 제외는 이름과 URL 둘 다 본다', () => {
  const ME: Me = {
    user: { id: 'u1', email: 'p@x.com', name: '김설계' },
    activeTenantId: 't1',
    memberships: [{ tenantId: 't1', tenantName: '사무소', kind: 'personal', role: 'owner' }],
    security: { totpEnabled: false, keySetupDoneAt: null, sessionDeviceId: null, mfaAt: null },
  };
  afterEach(() => vi.unstubAllGlobals());

  async function call(url: string, endpoint: string) {
    const store = makeStore({ devTools: false });
    store.dispatch(sessionActions.setSession({ accessToken: 'old', me: ME }));
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 }));
    const refresh = vi.fn(async () => new Response(JSON.stringify({ accessToken: 'new', expiresIn: 900, userId: ME.user.id, activeTenantId: ME.activeTenantId }), { status: 200 }));
    vi.stubGlobal('fetch', refresh);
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
    const res = await bq(url, api, {});
    return { res, fetchFn, refresh };
  }

  it.each(['/v1/auth/login', '/v1/me/active-tenant', '/v1/devices/first', '/v1/devices/d1/use', '/v1/auth/totp/verify?x=1'])(
    '이름이 달라도 %s 401은 refresh하지 않는다',
    async (url) => {
      const { res, fetchFn, refresh } = await call(url, 'someFeatureEndpoint');
      expect(res.error).toMatchObject({ status: 401 });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it('일반 경로의 401은 기존대로 refresh 후 재시도한다', async () => {
    const { fetchFn, refresh } = await call('/v1/customers', 'listCustomers');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('패턴 목록', () => {
    expect(NO_REAUTH_URL.some((re) => re.test('/v1/devices'))).toBe(false);
    expect(NO_REAUTH_URL.some((re) => re.test('/v1/devices/d1/revoke'))).toBe(false);
  });
});
