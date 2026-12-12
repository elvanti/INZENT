import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';
import { PublicDataError, type PublicDataClient } from '../src/adapters/public-data/data-go-kr.js';

// 도구 검색(질병코드·약·병원·약국): 공공데이터포털 어댑터를 가짜로 바꿔 경로만 본다(어댑터 해석은 adapters/public-data.test.ts)
vi.setConfig({ testTimeout: 60_000 });
const calls: string[] = [];
const empty = async () => ({ items: [], total: 0 });
const fake: PublicDataClient = {
  listFacilities: empty,
  listDrugs: empty,
  listDiseases: empty,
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
  searchHospitals: async (q) => {
    calls.push(`h:${JSON.stringify(q)}`);
    return {
      items: [
        { id: 'H1', name: '가짜병원', kind: '병원', address: '서울 가짜구', phone: '02-0', homepage: '', postNo: '', openedOn: '', doctors: 3, distance: null },
      ],
      total: 1,
    };
  },
  searchPharmacies: async (q) => {
    calls.push(`p:${JSON.stringify(q)}`);
    return { items: [], total: 0 };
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
  it('업체 오류는 502, 운영 로그 없이도 알 수 있게 원인 코드(업체 결과 번호)를 응답에 싣는다', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/tools/diseases?q=%EA%B3%A0%EC%9E%A5', headers: bearer(P.fresh) });
    expect(r.statusCode).toBe(502);
    expect(r.json().error).toMatchObject({ code: 'search_failed', reason: 'disease_30' });
    expect(r.json().error.requestId).toBeTruthy();
  });
  it('인증키가 없으면 503', async () => {
    const r = await off.app.inject({ method: 'GET', url: '/v1/tools/drugs?q=a', headers: bearer(Q.fresh) });
    expect(r.statusCode).toBe(503);
  });
});

describe('GET /v1/tools/hospitals·pharmacies', () => {
  const get = (url: string, u: KeyedUser = P, app: TestApp = t) => app.app.inject({ method: 'GET', url, headers: bearer(u.fresh) });
  it('조건을 어댑터에 넘기고 결과를 준다(빈 조건은 빠진다)', async () => {
    calls.length = 0;
    const h = await get(`/v1/tools/hospitals?name=${encodeURIComponent('가짜')}&sido=110000&kind=21&dept=05&page=2`);
    expect(h.statusCode).toBe(200);
    expect(h.json().items[0]).toMatchObject({ name: '가짜병원', doctors: 3 });
    const p = await get(`/v1/tools/pharmacies?emdong=${encodeURIComponent('가짜동')}`);
    expect(p.json()).toEqual({ items: [], total: 0 });
    expect(calls).toEqual([
      'h:{"name":"가짜","sido":"110000","page":2,"kind":"21","dept":"05"}',
      'p:{"emdong":"가짜동","page":1}',
    ]);
  });
  it('이름·시도·읍면동이 모두 없으면 400(종별만으로 전국 목록을 부르지 않는다), 모르는 코드도 400', async () => {
    calls.length = 0;
    const broad = await get('/v1/tools/hospitals?kind=11');
    expect(broad.statusCode).toBe(400);
    expect(broad.json().error.code).toBe('search_too_broad');
    expect((await get('/v1/tools/pharmacies')).statusCode).toBe(400);
    expect((await get('/v1/tools/hospitals?sido=999999')).statusCode).toBe(400);
    expect((await get('/v1/tools/hospitals?sido=110000&dept=99')).statusCode).toBe(400);
    expect(calls).toEqual([]);
  });
  it('내 주변: 위도·경도·반경을 near 로 묶어 넘기고(반경 없으면 1km), 위치만으로도 찾는다', async () => {
    calls.length = 0;
    expect((await get('/v1/tools/pharmacies?lat=37.5&lng=127.03&radius=500')).statusCode).toBe(200);
    expect((await get('/v1/tools/hospitals?lat=37.5&lng=127.03&dept=05')).statusCode).toBe(200);
    expect(calls).toEqual([
      'p:{"page":1,"near":{"lat":37.5,"lng":127.03,"radius":500}}',
      'h:{"page":1,"dept":"05","near":{"lat":37.5,"lng":127.03,"radius":1000}}',
    ]);
  });
  it('내 주변: 위도·경도 하나만, 국내 범위 밖, 정해지지 않은 반경은 400', async () => {
    calls.length = 0;
    expect((await get('/v1/tools/pharmacies?lat=37.5')).json().error.code).toBe('bad_location');
    expect((await get('/v1/tools/pharmacies?lat=51.5&lng=-0.1')).statusCode).toBe(400);
    expect((await get('/v1/tools/pharmacies?lat=37.5&lng=127&radius=20000')).statusCode).toBe(400);
    expect(calls).toEqual([]);
  });
  it('로그인 없음 401, 인증키 없으면 503', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/v1/tools/pharmacies?sido=110000' })).statusCode).toBe(401);
    expect((await get('/v1/tools/pharmacies?sido=110000', Q, off)).statusCode).toBe(503);
  });
});
