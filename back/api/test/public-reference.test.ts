import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';
import {
  PublicDataError,
  type DiseaseHit,
  type DrugHit,
  type FacilityRecord,
  type PublicDataClient,
  type SearchPage,
} from '../src/adapters/public-data/data-go-kr.js';
import { fetchAll, syncDue } from '../src/modules/public-reference/index.js';

// 0061 공공데이터 검색 자료: 서버가 업체 목록을 쪽마다 받아 DB 에 두고, 받아 둔 뒤로는 DB 에서 찾는다. 값은 모두 가짜
vi.setConfig({ testTimeout: 60_000 });

const fac = (id: string, o: Partial<FacilityRecord> = {}): FacilityRecord => ({
  id,
  name: `가짜병원${id}`,
  kind: '의원',
  address: '부산광역시 가짜구 가짜로 1',
  phone: '051-000-0000',
  homepage: '',
  postNo: '',
  openedOn: '',
  doctors: 1,
  distance: null,
  clCd: '31',
  sidoCd: '210000',
  emdong: '좌동',
  lat: 35.17,
  lng: 129.17,
  ...o,
});
const HOSPITALS = [
  fac('H1', { name: '가짜정형외과의원', lat: 35.17, lng: 129.17 }),
  fac('H2', { name: '가짜내과의원', lat: 35.171, lng: 129.171 }), // 약 140m
  fac('H3', { name: '멀리병원', clCd: '21', kind: '병원', lat: 35.2, lng: 129.2, emdong: '우동' }), // 약 4km
  fac('H4', { name: '서울가짜의원', sidoCd: '110000', emdong: '신내동', lat: 37.6, lng: 127.09 }),
];
const PHARMACIES = [fac('P1', { name: '가짜약국', kind: '약국', clCd: '81' })];
const DRUGS: DrugHit[] = [
  { itemSeq: 'D1', name: '가짜정', company: '가짜제약', efficacy: '두통', usage: '', warning: '', caution: '', interaction: '', sideEffect: '', storage: '' },
  { itemSeq: 'D2', name: '다른정', company: '가짜제약', efficacy: '', usage: '', warning: '', caution: '', interaction: '', sideEffect: '', storage: '' },
];
// KCD 흉내: A 로 시작하는 코드 5000개 + 고혈압. 업체는 코드 앞부분으로 찾는다고 본다
const DISEASES: DiseaseHit[] = [
  ...Array.from({ length: 5000 }, (_, i) => ({ code: `A${String(i).padStart(4, '0')}`, name: `가짜병${i}` })),
  { code: 'I10', name: '본태성(일차성) 고혈압' },
];

/** 쪽 나누기 흉내. cap 을 주면 업체가 그보다 큰 쪽을 주지 않는다 */
const paged = <T,>(rows: T[], p: number, size: number, cap = Infinity): SearchPage<T> => {
  const n = Math.min(size, cap);
  return { items: rows.slice((p - 1) * n, p * n), total: rows.length };
};

function fakeClient(o: { failDrugsAt?: number; hospitalCap?: number } = {}) {
  const calls: string[] = [];
  const client: PublicDataClient = {
    listFacilities: async (what, p, s, dept) => {
      calls.push(`list:${what}:${dept ?? ''}:${p}`);
      if (what === 'pharmacy') return paged(PHARMACIES, p, s);
      if (dept === '05') return paged(HOSPITALS.filter((h) => h.id === 'H1'), p, s);
      if (dept) return paged([], p, s);
      return paged(HOSPITALS, p, s, o.hospitalCap);
    },
    listDrugs: async (p, s) => {
      if (o.failDrugsAt && p >= o.failDrugsAt) throw new PublicDataError('drug_22');
      return paged(DRUGS, p, s, 1); // 한 쪽에 하나씩: 여러 쪽을 받는다
    },
    listDiseases: async (letter, t, p, s) =>
      paged(
        DISEASES.filter((d) => d.code.startsWith(letter) && (t === '1') === (d.code.length === 3)),
        p,
        s,
      ),
    searchDiseases: async () => (calls.push('live:disease'), { items: [], total: 0 }),
    searchDrugs: async () => (calls.push('live:drug'), { items: [], total: 0 }),
    searchHospitals: async () => (calls.push('live:hospital'), { items: [], total: 0 }),
    searchPharmacies: async () => (calls.push('live:pharmacy'), { items: [], total: 0 }),
  };
  return { client, calls };
}
const log = { info: () => undefined, warn: () => undefined };

let t: TestApp;
let P: KeyedUser;
const fake = fakeClient();
beforeAll(async () => {
  t = await startTestApp({ publicData: fake.client });
  ({ planner: P } = await orgWithKeyedPlanner(t, 'pr'));
}, 180_000);
afterAll(async () => {
  await t?.close();
});
const get = (url: string) => t.app.inject({ method: 'GET', url, headers: bearer(P.fresh) });

describe('fetchAll', () => {
  it('업체가 바란 것보다 작은 쪽을 주면 그 크기로 맞춰 처음부터 받는다', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => i);
    const seen: string[] = [];
    const got = await fetchAll('x', async (p, s) => (seen.push(`${p}/${s}`), paged(rows, p, s, 10)), 1000);
    expect(got).toEqual(rows);
    expect(seen).toEqual(['1/1000', '1/10', '2/10', '3/10']);
  });
  it('전체의 95% 를 못 받으면 incomplete', async () => {
    await expect(fetchAll('x', async (p) => ({ items: p === 1 ? [1] : [], total: 50 }), 1)).rejects.toMatchObject({
      reason: 'x_incomplete',
    });
  });
});

describe('동기화 전: 실시간 API 로 찾는다', () => {
  it('받아 둔 자료가 없으면 업체 검색을 부른다', async () => {
    expect((await get('/v1/tools/pharmacies?sido=210000')).statusCode).toBe(200);
    expect(fake.calls).toContain('live:pharmacy');
  });
});

describe('동기화(syncDue)', () => {
  it('다섯 자료를 모두 받아 넣고, 7일 안에는 다시 받지 않는다', async () => {
    const r = await syncDue({ db: t.deps.db, client: fake.client, now: () => t.clock.now, log });
    expect(r).toEqual({ hospital: 4, pharmacy: 1, hospital_dept: 1, drug: 2, disease: 5001 });
    const rows = await t.pg.query<{ dataset: string; status: string; row_count: number }>(
      'select dataset, status, row_count from ref.public_data_sync order by dataset',
    );
    expect(rows.rows.every((x) => x.status === 'idle')).toBe(true);
    const st = (await get('/v1/tools/reference-status')).json().items;
    expect(st.find((x: { dataset: string }) => x.dataset === 'hospital')).toEqual({
      dataset: 'hospital',
      status: 'idle',
      syncedAt: expect.stringMatching(/^2026-11-18T10:00:\d\dZ$/),
      rowCount: 4,
      failReason: null,
    });
    expect(await syncDue({ db: t.deps.db, client: fake.client, now: () => t.clock.now + 6 * 86400_000, log })).toEqual({});
  });
});

describe('동기화 뒤: DB 에서 찾는다(업체를 부르지 않는다)', () => {
  it('병원: 이름 일부·시도·읍면동·종별·진료과목', async () => {
    // 받아 둔 자료 목록은 1분 기억하므로 시계를 넘긴다
    t.clock.now += 120_000;
    fake.calls.length = 0;
    const byName = (await get(`/v1/tools/hospitals?name=${encodeURIComponent('정형')}`)).json();
    expect(byName).toMatchObject({ total: 1, items: [{ id: 'H1', name: '가짜정형외과의원', kind: '의원', distance: null }] });
    const area = (await get(`/v1/tools/hospitals?sido=210000&emdong=${encodeURIComponent('좌동')}`)).json();
    expect(area.items.map((h: { id: string }) => h.id)).toEqual(['H2', 'H1']); // 이름 차례
    expect((await get('/v1/tools/hospitals?sido=210000&kind=21')).json().items.map((h: { id: string }) => h.id)).toEqual(['H3']);
    expect((await get('/v1/tools/hospitals?sido=210000&dept=05')).json().items.map((h: { id: string }) => h.id)).toEqual(['H1']);
    expect(fake.calls.filter((c) => c.startsWith('live:'))).toEqual([]);
  });
  it('내 주변: 반경 안만, 가까운 차례, 거리(m)', async () => {
    const r = (await get('/v1/tools/hospitals?lat=35.17&lng=129.17&radius=1000')).json();
    expect(r.items.map((h: { id: string }) => h.id)).toEqual(['H1', 'H2']);
    expect(r.items[0].distance).toBe(0);
    expect(r.items[1].distance).toBeGreaterThan(100);
    expect(r.items[1].distance).toBeLessThan(200);
    expect((await get('/v1/tools/hospitals?lat=35.17&lng=129.17&radius=5000')).json().total).toBe(3);
  });
  it('약국·약·질병(코드 앞부분·이름 일부), LIKE 특수문자는 글자로', async () => {
    expect((await get('/v1/tools/pharmacies?sido=210000')).json().items[0].name).toBe('가짜약국');
    expect((await get(`/v1/tools/drugs?q=${encodeURIComponent('가짜')}`)).json()).toMatchObject({ total: 1, items: [{ itemSeq: 'D1', efficacy: '두통' }] });
    expect((await get('/v1/tools/drugs?q=%25')).json().total).toBe(0);
    expect((await get('/v1/tools/diseases?q=i10')).json().items).toEqual([{ code: 'I10', name: '본태성(일차성) 고혈압', aliases: '' }]);
    expect((await get(`/v1/tools/diseases?q=${encodeURIComponent('고혈압')}`)).json().total).toBe(1);
    expect((await get('/v1/tools/diseases?q=A00&page=2')).json()).toMatchObject({ total: 100, items: expect.any(Array) });
    expect(fake.calls.filter((c) => c.startsWith('live:'))).toEqual([]);
  });
});

describe('세부정보·교통·전문병원(0062 파일 자료)', () => {
  it('받아 둔 자료로 찾든 실시간으로 찾든 요양기호가 같으면 붙이고, 없는 기관은 null·빈 목록', async () => {
    await t.pg.exec(`
      insert into ref.medical_facility_detail (ykiho, hours, lunch, closed_sun, er_day, parking_spaces, parking_fee, place)
        values ('H1', '[null,["0900","1800"],["0900","1800"],["0900","1800"],["0900","1800"],["0900","1800"],null]',
                '13:00~14:00', '전부 휴진', true, 12, 'free', '가짜역 1번 출구');
      insert into ref.medical_facility_transit (ykiho, seq, mode, route, stop) values
        ('H1', 2, '시내버스', '10', '가짜정류장'), ('H1', 1, '지하철', '2호선', '가짜역');
      insert into ref.medical_facility_specialty (ykiho, field) values ('H1', '척추'), ('H1', '관절');`);
    const r = (await get(`/v1/tools/hospitals?sido=210000&emdong=${encodeURIComponent('좌동')}`)).json();
    const h1 = r.items.find((h: { id: string }) => h.id === 'H1');
    expect(h1.detail).toMatchObject({
      hours: [null, { open: '0900', close: '1800' }, expect.anything(), expect.anything(), expect.anything(), expect.anything(), null],
      lunch: '13:00~14:00',
      closedSun: '전부 휴진',
      emergencyDay: true,
      emergencyNight: false,
      parkingSpaces: 12,
      parkingFee: 'free',
      place: '가짜역 1번 출구',
    });
    expect(h1.transit.map((x: { stop: string }) => x.stop)).toEqual(['가짜역', '가짜정류장']); // 파일 순서
    expect(h1.specialties).toEqual(['관절', '척추']);
    const h2 = r.items.find((h: { id: string }) => h.id === 'H2');
    expect(h2).toMatchObject({ detail: null, transit: [], specialties: [] });
    // 약국도 같은 모양(자료가 없으면 null)
    expect((await get('/v1/tools/pharmacies?sido=210000')).json().items[0]).toMatchObject({ detail: null, transit: [] });
  });
});

describe('질병코드 파일 자료(0063)', () => {
  it('다른 이름으로도 찾고, 파일로 넣은 자료는 동기화가 다시 받지 않는다', async () => {
    await t.pg.exec(`
      update ref.disease_code set aliases = '가짜다른이름' where code = 'I10';
      insert into ref.public_file_import (dataset, source, row_count) values ('disease', 'kcd-20260331', 1);
      update ref.public_data_sync set status = 'idle', synced_at = to_timestamp(${t.clock.now / 1000}) - interval '30 days'
       where dataset = 'disease';`);
    expect((await get(`/v1/tools/diseases?q=${encodeURIComponent('다른이름')}`)).json().items).toEqual([
      { code: 'I10', name: '본태성(일차성) 고혈압', aliases: '가짜다른이름' },
    ]);
    fake.calls.length = 0;
    const r = await syncDue({ db: t.deps.db, client: fake.client, now: () => t.clock.now, log });
    expect(r.disease).toBeUndefined();
    expect(fake.calls.filter((c) => c.startsWith('list:disease'))).toEqual([]);
    await t.pg.exec(`delete from ref.public_file_import where dataset = 'disease'`);
  });
});

describe('진료과목·의약품 파일 자료(0064)', () => {
  it('병원 결과에 진료과목·전문의 수를 붙이고, 약은 제품 목록에서 찾아 e약은요 설명이 있는 것을 먼저 보인다', async () => {
    await t.pg.exec(`
      insert into ref.medical_facility_subject (ykiho, subjects) values ('H1', '내과|정형외과(2)');
      insert into ref.drug_product (item_seq, name, company, rx_type, form) values
        ('P1', '가짜처방정', '가짜제약', '전문의약품', '정'),
        ('D1', '가짜두통약', '가짜회사', '일반의약품', '정');
      insert into ref.public_file_import (dataset, source, row_count) values ('drug_product', 'drug-20261130', 2);`);
    t.clock.now += 120_000; // 받아 둔 자료 목록 기억(1분)을 넘긴다
    const h1 = (await get(`/v1/tools/hospitals?name=${encodeURIComponent('정형')}`)).json().items[0];
    expect(h1.subjects).toEqual([
      { name: '내과', specialists: null },
      { name: '정형외과', specialists: 2 },
    ]);
    const drugs = (await get(`/v1/tools/drugs?q=${encodeURIComponent('가짜')}`)).json();
    expect(drugs.total).toBe(2);
    expect(drugs.items.map((d: { itemSeq: string }) => d.itemSeq)).toEqual(['D1', 'P1']); // 설명 있는 약 먼저
    expect(drugs.items[0]).toMatchObject({ efficacy: '두통', rxType: '일반의약품', form: '정' });
    expect(drugs.items[1]).toMatchObject({ name: '가짜처방정', efficacy: '', rxType: '전문의약품' });
    await t.pg.exec(`delete from ref.public_file_import where dataset = 'drug_product'`);
    t.clock.now += 120_000;
  });
});

describe('동기화 실패', () => {
  it('중간에 실패하면 예전 자료를 그대로 두고 원인 코드를 남기며, 6시간 안에는 다시 맡지 않는다', async () => {
    const bad = fakeClient({ failDrugsAt: 2 });
    const later = t.clock.now + 8 * 86400_000; // 7일이 지나 다시 받을 때
    const r = await syncDue({ db: t.deps.db, client: bad.client, now: () => later, log });
    expect(r.drug).toBe('drug_22');
    expect(r.hospital).toBe(4);
    const drug = await t.pg.query<{ status: string; fail_reason: string; n: number }>(
      `select status, fail_reason, (select count(*)::int from ref.drug_info) as n from ref.public_data_sync where dataset = 'drug'`,
    );
    expect(drug.rows[0]).toEqual({ status: 'failed', fail_reason: 'drug_22', n: 2 });
    expect(await syncDue({ db: t.deps.db, client: fake.client, now: () => later + 3600_000, log })).toEqual({});
    expect((await syncDue({ db: t.deps.db, client: fake.client, now: () => later + 7 * 3600_000, log })).drug).toBe(2);
  });
});
