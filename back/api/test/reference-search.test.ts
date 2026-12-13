import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// 도구 검색(질병코드·약·병원·약국): 배포 때 파일로 넣은 DB 자료(0061~0065)에서만 찾는다. 외부 API 는 없다. 값은 모두 가짜
vi.setConfig({ testTimeout: 60_000 });

let t: TestApp;
let P: KeyedUser;
beforeAll(async () => {
  t = await startTestApp();
  ({ planner: P } = await orgWithKeyedPlanner(t, 'rs'));
}, 180_000);
afterAll(async () => {
  await t?.close();
});
const get = (url: string) => t.app.inject({ method: 'GET', url, headers: bearer(P.fresh) });
const q = encodeURIComponent;
/** 넣어 둔 자료 목록은 1분 기억하므로 자료를 바꾼 뒤 시계를 넘긴다 */
const forget = () => {
  t.clock.now += 120_000;
};

describe('자료를 넣기 전', () => {
  it('검색은 503(응답 code 는 5xx 라 가려진다), 상태는 빈 목록', async () => {
    for (const url of [
      `/v1/tools/diseases?q=${q('고혈압')}`,
      `/v1/tools/drugs?q=${q('가짜')}`,
      '/v1/tools/hospitals?sido=210000',
      '/v1/tools/pharmacies?sido=210000',
    ]) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(503);
    }
    expect((await get('/v1/tools/reference-status')).json()).toEqual({ items: [] });
  });
});

describe('자료를 넣은 뒤: DB 에서 찾는다', () => {
  beforeAll(async () => {
    await t.pg.exec(`
      insert into ref.medical_facility (ykiho, kind, name, cl_cd, cl_nm, sido_cd, emdong, address, doctors, lat, lng) values
        ('H1', 'hospital', '가짜정형외과의원', '31', '의원', '210000', '좌동', '부산광역시 가짜구 가짜로 1', 1, 35.17, 129.17),
        ('H2', 'hospital', '가짜내과의원', '31', '의원', '210000', '좌동', '부산광역시 가짜구 가짜로 2', 1, 35.171, 129.171),
        ('H3', 'hospital', '멀리병원', '21', '병원', '210000', '우동', '부산광역시 가짜구 가짜로 3', 5, 35.2, 129.2),
        ('P1', 'pharmacy', '가짜약국', '81', '약국', '210000', '좌동', '부산광역시 가짜구 가짜로 4', null, 35.17, 129.17);
      insert into ref.medical_facility_dept (dept, ykiho) values ('05', 'H1');
      insert into ref.medical_facility_subject (ykiho, subjects) values ('H1', '내과|정형외과(2)');
      insert into ref.medical_facility_detail (ykiho, hours, lunch, closed_sun, er_day, parking_spaces, parking_fee, place)
        values ('H1', '[null,["0900","1800"],["0900","1800"],["0900","1800"],["0900","1800"],["0900","1800"],null]',
                '13:00~14:00', '전부 휴진', true, 12, 'free', '가짜역 1번 출구');
      insert into ref.medical_facility_transit (ykiho, seq, mode, route, stop) values
        ('H1', 2, '시내버스', '10', '가짜정류장'), ('H1', 1, '지하철', '2호선', '가짜역');
      insert into ref.medical_facility_specialty (ykiho, field) values ('H1', '척추'), ('H1', '관절');
      insert into ref.drug_product (item_seq, name, company, rx_type, form, atc) values
        ('P1', '가짜처방정', '가짜제약', '전문의약품', '정', ''), ('D1', '가짜두통약', '가짜회사', '일반의약품', '정', 'N02BE01');
      insert into ref.drug_info (item_seq, name, company, efficacy) values ('D1', '가짜두통약', '가짜회사', '두통');
      insert into ref.disease_code (code, name, aliases) values
        ('I10', '본태성(일차성) 고혈압', '가짜다른이름'), ('A000', '가짜콜레라', ''), ('A001', '가짜콜레라2', '');
      insert into ref.public_file_import (dataset, source, row_count) values
        ('hospital', 'facility-2026-09', 3), ('pharmacy', 'facility-2026-09', 1), ('hospital_dept', 'dept-2026-09', 1),
        ('hira_detail', 'hira-2026-09', 1), ('disease', 'kcd-20260331', 3), ('drug_product', 'drug-20261130', 2),
        ('drug_info', 'easy-20261212', 1);`);
    forget();
  });

  it('병원: 이름 일부·시도·읍면동·종별·진료과목, 이름 차례', async () => {
    const byName = (await get(`/v1/tools/hospitals?name=${q('정형')}`)).json();
    expect(byName).toMatchObject({ total: 1, items: [{ id: 'H1', name: '가짜정형외과의원', kind: '의원', distance: null }] });
    const area = (await get(`/v1/tools/hospitals?sido=210000&emdong=${q('좌동')}`)).json();
    expect(area.items.map((h: { id: string }) => h.id)).toEqual(['H2', 'H1']);
    expect((await get('/v1/tools/hospitals?sido=210000&kind=21')).json().items.map((h: { id: string }) => h.id)).toEqual(['H3']);
    expect((await get('/v1/tools/hospitals?sido=210000&dept=05')).json().items.map((h: { id: string }) => h.id)).toEqual(['H1']);
  });

  it('내 주변: 반경 안만, 가까운 차례, 거리(m)', async () => {
    const r = (await get('/v1/tools/hospitals?lat=35.17&lng=129.17&radius=1000')).json();
    expect(r.items.map((h: { id: string }) => h.id)).toEqual(['H1', 'H2']);
    expect(r.items[0].distance).toBe(0);
    expect(r.items[1].distance).toBeGreaterThan(100);
    expect(r.items[1].distance).toBeLessThan(200);
    expect((await get('/v1/tools/hospitals?lat=35.17&lng=129.17&radius=5000')).json().total).toBe(3);
  });

  it('읍면동: 번호 붙은 동은 그 이름과 번호 뗀 법정동을 함께 찾는다(대저1동·역삼1동)', async () => {
    await t.pg.exec(`insert into ref.medical_facility (ykiho, kind, name, cl_cd, cl_nm, sido_cd, emdong, address) values
      ('H7', 'hospital', '대저의원', '31', '의원', '390000', '대저1동', '가짜도 가짜로 7'),
      ('H8', 'hospital', '역삼의원', '31', '의원', '390000', '역삼동', '가짜도 가짜로 8')`);
    try {
      const ids = async (e: string) =>
        (await get(`/v1/tools/hospitals?sido=390000&emdong=${q(e)}`)).json().items.map((h: { id: string }) => h.id);
      expect(await ids('대저1동')).toEqual(['H7']);
      expect(await ids('역삼1동')).toEqual(['H8']);
      expect(await ids('역삼동')).toEqual(['H8']);
    } finally {
      await t.pg.exec(`delete from ref.medical_facility where ykiho in ('H7', 'H8')`);
    }
  });

  it('내 주변: 반경 가장자리(999m 북쪽)도 네모 범위에서 빠지지 않는다', async () => {
    // 위도 1도를 111,320m 로 잡으면 네모가 하버사인(반지름 6,371km) 원보다 0.1% 작아 가장자리가 빠졌다
    await t.pg.exec(`insert into ref.medical_facility (ykiho, kind, name, cl_cd, cl_nm, sido_cd, emdong, address, lat, lng)
      values ('H9', 'hospital', '가장자리의원', '31', '의원', '500000', '가짜동', '가짜도 가짜로 9', 33.008988, 126.0)`);
    try {
      const r = (await get('/v1/tools/hospitals?lat=33&lng=126&radius=1000')).json();
      expect(r.items.map((h: { id: string; distance: number }) => [h.id, h.distance])).toEqual([['H9', 999]]);
    } finally {
      await t.pg.exec(`delete from ref.medical_facility where ykiho = 'H9'`);
    }
  });

  it('세부정보·교통·전문병원·진료과목을 붙이고, 없는 기관은 null·빈 목록', async () => {
    const r = (await get(`/v1/tools/hospitals?sido=210000&emdong=${q('좌동')}`)).json();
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
    expect(h1.subjects).toEqual([
      { name: '내과', specialists: null },
      { name: '정형외과', specialists: 2 },
    ]);
    expect(r.items.find((h: { id: string }) => h.id === 'H2')).toMatchObject({
      detail: null,
      transit: [],
      specialties: [],
      subjects: [],
    });
    expect((await get('/v1/tools/pharmacies?sido=210000')).json().items[0]).toMatchObject({ name: '가짜약국', detail: null });
  });

  it('약: 제품 목록에서 이름 일부로, 설명 있는 약 먼저, LIKE 특수문자는 글자로', async () => {
    const drugs = (await get(`/v1/tools/drugs?q=${q('가짜')}`)).json();
    expect(drugs.items.map((d: { itemSeq: string }) => d.itemSeq)).toEqual(['D1', 'P1']);
    expect(drugs.items[0]).toMatchObject({ efficacy: '두통', rxType: '일반의약품', form: '정', atc: 'N02BE01' });
    expect(drugs.items[1]).toMatchObject({ name: '가짜처방정', efficacy: '', rxType: '전문의약품', atc: '' });
    expect((await get('/v1/tools/drugs?q=%25')).json().total).toBe(0);
  });

  it('질병: 코드 앞부분·이름·다른 이름', async () => {
    expect((await get('/v1/tools/diseases?q=i10')).json().items).toEqual([
      { code: 'I10', name: '본태성(일차성) 고혈압', aliases: '가짜다른이름' },
    ]);
    expect((await get(`/v1/tools/diseases?q=${q('고혈압')}`)).json().total).toBe(1);
    expect((await get(`/v1/tools/diseases?q=${q('다른이름')}`)).json().total).toBe(1);
    expect((await get('/v1/tools/diseases?q=A00')).json().total).toBe(2);
  });

  it('자료 기준 상태: 넣은 폴더 이름·때·건수', async () => {
    const items = (await get('/v1/tools/reference-status')).json().items;
    expect(items).toContainEqual({
      dataset: 'hospital',
      source: 'facility-2026-09',
      importedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      rowCount: 3,
    });
    expect(items).toContainEqual(expect.objectContaining({ dataset: 'drug_info', source: 'easy-20261212' }));
    expect(items).toHaveLength(7);
  });

  it('진료과목 자료가 없으면 과목으로 좁힌 검색만 503', async () => {
    await t.pg.exec(`delete from ref.public_file_import where dataset = 'hospital_dept'`);
    forget();
    expect((await get('/v1/tools/hospitals?sido=210000&dept=05')).statusCode).toBe(503);
    expect((await get('/v1/tools/hospitals?sido=210000')).statusCode).toBe(200);
    await t.pg.exec(`insert into ref.public_file_import (dataset, source) values ('hospital_dept', 'dept-2026-09')`);
    forget();
  });
});

describe('입력 검사', () => {
  it('검색어 없음 400, 로그인 없음 401', async () => {
    expect((await get('/v1/tools/diseases?q=')).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/v1/tools/pharmacies?sido=110000' })).statusCode).toBe(401);
  });
  it('이름·시도·읍면동·위치가 모두 없으면 400, 모르는 코드도 400', async () => {
    const broad = await get('/v1/tools/hospitals?kind=11');
    expect(broad.statusCode).toBe(400);
    expect(broad.json().error.code).toBe('search_too_broad');
    expect((await get('/v1/tools/pharmacies')).statusCode).toBe(400);
    expect((await get('/v1/tools/hospitals?sido=999999')).statusCode).toBe(400);
    expect((await get('/v1/tools/hospitals?sido=110000&dept=99')).statusCode).toBe(400);
  });
  it('내 주변: 위도·경도 하나만, 국내 범위 밖, 정해지지 않은 반경은 400', async () => {
    expect((await get('/v1/tools/pharmacies?lat=37.5')).json().error.code).toBe('bad_location');
    expect((await get('/v1/tools/pharmacies?lat=51.5&lng=-0.1')).statusCode).toBe(400);
    expect((await get('/v1/tools/pharmacies?lat=37.5&lng=127&radius=20000')).statusCode).toBe(400);
  });
});
