import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';
import { PublicDataError, type PublicDataClient } from '../src/adapters/public-data/data-go-kr.js';

// 도구 검색(질병코드·약): 공공데이터포털 어댑터를 가짜로 바꿔 경로만 본다(어댑터 해석은 adapters/public-data.test.ts)
vi.setConfig({ testTimeout: 60_000 });
const calls: string[] = [];
const fake: PublicDataClient = {
  searchDiseases: async (q, page) => {
    calls.push(`d:${q}:${page}`);
    if (q === '고장') throw new PublicDataError('disease_30');
    return { items: [{ code: 'I10', name: '본태성(일차성) 고혈압' }], total: 1 };
  },
  searchDrugs: async (q, page) => {
    calls.push(`m:${q}:${page}`);
    return {
      items: [
        {
          itemSeq: '200000001',
          name: '가짜정',
          company: '가짜제약',
          efficacy: '두통',
          usage: '1정',
          warning: '',
          caution: '',
          interaction: '',
          sideEffect: '',
          storage: '실온',
        },
      ],
      total: 1,
    };
  },
};
let t: TestApp;
let off: TestApp;
let P: KeyedUser;
let Q: KeyedUser;
beforeAll(async () => {
  t = await startTestApp({ publicData: fake });
  ({ planner: P } = await orgWithKeyedPlanner(t, 'rs'));
  off = await startTestApp();
  ({ planner: Q } = await orgWithKeyedPlanner(off, 'ro'));
}, 180_000);
afterAll(async () => {
  await t?.close();
  await off?.close();
});

describe('GET /v1/tools/diseases·drugs', () => {
  it('검색어·쪽을 어댑터에 넘기고 결과를 그대로 준다', async () => {
    const d = await t.app.inject({ method: 'GET', url: '/v1/tools/diseases?q=%EA%B3%A0%ED%98%88%EC%95%95', headers: bearer(P.fresh) });
    expect(d.json()).toEqual({ items: [{ code: 'I10', name: '본태성(일차성) 고혈압' }], total: 1 });
    const m = await t.app.inject({ method: 'GET', url: '/v1/tools/drugs?q=%EA%B0%80%EC%A7%9C&page=2', headers: bearer(P.fresh) });
    expect(m.json().items[0].name).toBe('가짜정');
    expect(calls).toEqual(['d:고혈압:1', 'm:가짜:2']);
  });
  it('검색어 없음 400, 로그인 없음 401', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/v1/tools/diseases?q=', headers: bearer(P.fresh) })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/v1/tools/drugs?q=a' })).statusCode).toBe(401);
  });
  it('업체 오류는 502(원인 코드는 응답에 없음)', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/tools/diseases?q=%EA%B3%A0%EC%9E%A5', headers: bearer(P.fresh) });
    expect(r.statusCode).toBe(502); // 5xx 는 errors.ts 가 internal_error 로 가린다. 웹은 상태 번호로 구분
    expect(r.body).not.toContain('disease_30');
  });
  it('인증키가 없으면 503', async () => {
    const r = await off.app.inject({ method: 'GET', url: '/v1/tools/drugs?q=a', headers: bearer(Q.fresh) });
    expect(r.statusCode).toBe(503);
  });
});
