import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { importPublicFiles, sourceDay } from '../src/tasks/public-files';
import { apiSource, refreshPublicData } from '../src/tasks/public-refresh';

vi.setConfig({ testTimeout: 120_000 });

// 가짜 인증키·가짜 기관(요양기호도 가짜)
const KEY = 'fake-key-0000';
const NOW = Date.UTC(2026, 11, 19, 0, 0); // 한국 2026-12-19
const HOSPITALS = 10_200;
const PHARMACIES = 5_100;
const DRUGS = 1_050;

const xmlPage = (items: string[], total: number) =>
  `<response><header><resultCode>00</resultCode></header><body><items>${items.join('')}</items><totalCount>${total}</totalCount></body></response>`;
const facilityItem = (id: string) =>
  `<item><ykiho>${id}</ykiho><yadmNm>가나 ${id}</yadmNm><clCd>31</clCd><clCdNm>의원</clCdNm><sidoCd>110000</sidoCd>` +
  `<emdongNm>가나동</emdongNm><addr>서울 가나구 &amp; 다라로 1</addr><telno>02-000-0000</telno><estbDd>20200101</estbDd>` +
  `<drTotCnt>2</drTotCnt><XPos>127.01</XPos><YPos>37.51</YPos></item>`;

type Opts = {
  hospitalPrefix?: string;
  /** 이 자료는 업체 결과 코드 오류로 */
  failCode?: { what: 'hospital' | 'pharmacy' | 'drug'; code: string };
  /** 처음 몇 번은 500 */
  flaky?: number;
  /** 약 전체 건수(기본 DRUGS) */
  drugs?: number;
  /** 이 쪽들은 1쪽을 다시 준다(겹친 쪽) */
  dupPages?: number[];
  blank?: number;
  recover?: boolean;
};
/** 가짜 업체: 주소로 자료를 나누고 pageNo·numOfRows 대로 자른다. 부른 주소를 모아 둔다 */
function fakeVendor(o: Opts = {}) {
  const calls: URL[] = [];
  let flaky = o.flaky ?? 0;
  const impl = async (input: string | URL | Request) => {
    const u = new URL(String(input));
    calls.push(u);
    if (flaky > 0) {
      flaky--;
      return new Response('busy', { status: 503 });
    }
    const asked = Number(u.searchParams.get('pageNo'));
    const page = o.dupPages?.includes(asked) ? 1 : asked;
    const size = Number(u.searchParams.get('numOfRows'));
    const what = u.pathname.includes('Hosp') ? 'hospital' : u.pathname.includes('Parmacy') ? 'pharmacy' : 'drug';
    if (o.failCode?.what === what)
      return new Response(
        `<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>${o.failCode.code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`,
      );
    const from = (page - 1) * size;
    if (what === 'drug') {
      const drugs = o.drugs ?? DRUGS;
      const items = Array.from({ length: Math.max(0, Math.min(size, drugs - from)) }, (_, i) => ({
        itemSeq: String(200000000 + from + i),
        itemName: `가짜정 ${from + i}`,
        entpName: '가짜제약',
        efcyQesitm: '<p>두통에 씁니다.</p>',
        useMethodQesitm: '하루 한 번',
        atpnWarnQesitm: '',
        atpnQesitm: '',
        intrcQesitm: '',
        seQesitm: '',
        depositMethodQesitm: '실온',
      }));
      const emptyPage = page === o.blank &&
        (!o.recover || calls.filter((c) => c.searchParams.get('pageNo') === String(page)).length === 1);
      return new Response(JSON.stringify({
        header: { resultCode: '00' },
        body: { totalCount: drugs, items: emptyPage ? [] : items },
      }));
    }
    const total = what === 'hospital' ? HOSPITALS : PHARMACIES;
    const prefix = what === 'hospital' ? (o.hospitalPrefix ?? 'H') : 'P';
    const ids = Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, i) => `${prefix}${from + i}`);
    return new Response(xmlPage(ids.map(facilityItem), total));
  };
  return { calls, fetch: impl as typeof fetch };
}

const noSleep = () => Promise.resolve();
const deps = (v: ReturnType<typeof fakeVendor>) => ({ key: KEY, fetch: v.fetch, now: () => NOW, sleep: noSleep });

let pg: PGlite;
let root: string;
const count = async (t: string, where = 'true') =>
  Number((await pg.query<{ n: number }>(`select count(*)::int n from ref.${t} where ${where}`)).rows[0]!.n);
const imports = async () =>
  Object.fromEntries(
    (
      await pg.query<{ dataset: string; source: string; row_count: number; refresh_error: string | null }>(
        'select dataset, source, row_count, refresh_error from ref.public_file_import order by dataset',
      )
    ).rows.map((r) => [r.dataset, r]),
  );

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  root = mkdtempSync(join(tmpdir(), 'pubrefresh-'));
}, 180_000);
afterAll(async () => {
  await pg?.close();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(async () => {
  await pg.query('delete from ref.medical_facility');
  await pg.query('delete from ref.drug_info');
  await pg.query('delete from ref.public_file_import');
});

describe('공공데이터 주간 갱신(0068)', () => {
  it('병원·약국·e약은요를 받아 통째로 넣고 api-<한국 날짜> 로 기록한다', async () => {
    const v = fakeVendor();
    const r = await refreshPublicData(pg, deps(v));
    expect(r).toEqual({
      facility: { status: 'refreshed', source: 'api-20261219', hospital: HOSPITALS, pharmacy: PHARMACIES },
      drug_info: { status: 'refreshed', source: 'api-20261219', drug_info: DRUGS },
    });
    expect(await count('medical_facility', `kind = 'hospital'`)).toBe(HOSPITALS);
    expect(await count('medical_facility', `kind = 'pharmacy'`)).toBe(PHARMACIES);
    expect(await count('drug_info')).toBe(DRUGS);
    const row = (
      await pg.query<{ address: string; lat: number; lng: number; cl_nm: string }>(
        `select address, lat, lng, cl_nm from ref.medical_facility where ykiho = 'H5'`,
      )
    ).rows[0];
    // XML 글자 되돌리기, 좌표 XPos = 경도·YPos = 위도
    expect(row).toEqual({ address: '서울 가나구 & 다라로 1', lat: 37.51, lng: 127.01, cl_nm: '의원' });
    const efficacy = (await pg.query<{ efficacy: string }>(`select efficacy from ref.drug_info limit 1`)).rows[0];
    expect(efficacy?.efficacy).toBe('두통에 씁니다.');
    const rec = await imports();
    expect(rec.hospital).toMatchObject({ source: 'api-20261219', row_count: HOSPITALS, refresh_error: null });
    expect(rec.drug_info).toMatchObject({ source: 'api-20261219', row_count: DRUGS, refresh_error: null });
    // 업체 호출: 병원 11쪽·약국 6쪽(1000개씩)·약 11쪽(100개씩)
    expect(v.calls.length).toBe(11 + 6 + 11);
  });

  it('요양기호가 지금 자료와 거의 겹치지 않으면 바꾸지 않고 원인만 남긴다(세부정보·진료과목 짝 보호)', async () => {
    await refreshPublicData(pg, deps(fakeVendor()));
    const r = await refreshPublicData(pg, { ...deps(fakeVendor({ hospitalPrefix: 'X' })), now: () => NOW + 7 * 864e5 });
    expect(r.facility).toEqual({ status: 'failed', reason: 'facility_ykiho_mismatch' });
    expect(r.drug_info.status).toBe('refreshed');
    expect(await count('medical_facility', `ykiho like 'H%'`)).toBe(HOSPITALS);
    const rec = await imports();
    expect(rec.hospital).toMatchObject({ source: 'api-20261219', refresh_error: 'facility_ykiho_mismatch' });
    expect(rec.pharmacy).toMatchObject({ refresh_error: 'facility_ykiho_mismatch' });
    expect(rec.drug_info).toMatchObject({ source: 'api-20261226', refresh_error: null });
  });

  it('업체 오류 코드면 그 자료만 실패하고 원인 코드만 남긴다(인증키는 어디에도 없다)', async () => {
    const r = await refreshPublicData(pg, deps(fakeVendor({ failCode: { what: 'pharmacy', code: '30' } })));
    expect(r.facility).toEqual({ status: 'failed', reason: 'pharmacy_30' });
    expect(r.drug_info.status).toBe('refreshed');
    // 처음 넣는 자료가 실패하면 기록 줄을 만들지 않는다(검색이 빈 자료를 쓰지 않게)
    const rec = await imports();
    expect(rec.hospital).toBeUndefined();
    expect(await count('medical_facility')).toBe(0);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('쪽이 겹쳐 와서 중복을 뺀 건수가 알린 전체의 95% 미만이면 바꾸지 않는다', async () => {
    // 1,300건을 알리고 2·3쪽이 1쪽과 같다: 받은 줄은 1,300이지만 고유한 약은 1,100
    const r = await refreshPublicData(pg, deps(fakeVendor({ drugs: 1300, dupPages: [2, 3] })));
    expect(r.drug_info).toEqual({ status: 'failed', reason: 'drug_incomplete' });
    expect(await count('drug_info')).toBe(0);
  });

  it('연결이 잠깐 안 되면(5xx) 다시 받는다', async () => {
    const r = await refreshPublicData(pg, deps(fakeVendor({ flaky: 2 })));
    expect(r.facility.status).toBe('refreshed');
    expect(r.drug_info.status).toBe('refreshed');
  });

  it('5xx 가 계속되면 http_<코드> 로 실패한다', async () => {
    const r = await refreshPublicData(pg, deps(fakeVendor({ flaky: 1000 })));
    expect(r.facility).toEqual({ status: 'failed', reason: 'http_503' });
    expect(r.drug_info).toEqual({ status: 'failed', reason: 'http_503' });
  });

  it('bz_jobs 역할로 돌 수 있고, 앱(bz_app)은 여전히 쓰지 못한다', async () => {
    await pg.query('set role bz_jobs');
    try {
      const r = await refreshPublicData(pg, deps(fakeVendor()));
      expect(r.facility.status).toBe('refreshed');
      expect(r.drug_info.status).toBe('refreshed');
    } finally {
      await pg.query('reset role');
    }
    await pg.query('set role bz_app');
    try {
      await expect(pg.query('delete from ref.medical_facility')).rejects.toThrow(/permission denied/);
      await expect(pg.query(`update ref.public_file_import set refresh_error = 'x'`)).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await pg.query('reset role');
    }
  });
});

describe('배포의 파일 넣기와 주간 갱신의 앞뒤', () => {
  const writeFacility = (source: string, prefix: string) => {
    const dir = join(root, 'public-reference', source);
    mkdirSync(dir, { recursive: true });
    const rows = (kind: string, n: number, p: string) =>
      Array.from({ length: n }, (_, i) => JSON.stringify({ ykiho: `${p}${i}`, name: `파일 ${kind} ${i}` })).join('\n');
    writeFileSync(join(dir, 'hospital.jsonl.gz'), gzipSync(rows('병원', HOSPITALS, prefix)));
    writeFileSync(join(dir, 'pharmacy.jsonl.gz'), gzipSync(rows('약국', PHARMACIES, 'P')));
  };

  it('기준일 비교: 기준월은 그달 1일', () => {
    expect(sourceDay('facility-2026-09')).toBe('20260901');
    expect(sourceDay('easy-20261130')).toBe('20261130');
    expect(sourceDay(apiSource(NOW))).toBe('20261219');
  });

  it('API 로 넣은 자료보다 오래된 파일은 다시 넣지 않고, 더 최근 파일은 넣는다', async () => {
    await refreshPublicData(pg, deps(fakeVendor()));
    writeFacility('facility-2026-09', 'H');
    const r1 = await importPublicFiles(pg, root);
    expect(r1.facility).toEqual({ status: 'api_newer', source: 'facility-2026-09', current: 'api-20261219' });
    expect(await count('medical_facility', `name like '가나%'`)).toBe(HOSPITALS + PHARMACIES);

    writeFacility('facility-2027-03', 'H');
    const r2 = await importPublicFiles(pg, root);
    expect(r2.facility).toMatchObject({ status: 'imported', source: 'facility-2027-03' });
    expect(await count('medical_facility', `name like '파일%'`)).toBe(HOSPITALS + PHARMACIES);
  });
});

it('공급처가 중간에 빈 쪽을 보내도 아직 요청하지 않은 마지막 쪽 자료를 잃지 않는다', async () => {
  const opts = { drugs: 4000, failCode: { what: 'hospital' as const, code: '30' } };
  const ok = await refreshPublicData(pg, deps(fakeVendor(opts)));
  expect(ok.drug_info.status).toBe('refreshed');
  expect(await count('drug_info')).toBe(4000);
  const v = fakeVendor({ ...opts, blank: 39 });
  const again = await refreshPublicData(pg, deps(v));
  const received = await count('drug_info');
  expect(again.drug_info).toEqual({ status: 'failed', reason: 'drug_incomplete' });
  expect(received).toBe(4000);
  expect(v.calls.filter((c) => c.searchParams.get('pageNo') === '39').length).toBeGreaterThan(1);
  const retry = await refreshPublicData(pg, deps(fakeVendor({ ...opts, blank: 39, recover: true })));
  expect(retry.drug_info.status).toBe('refreshed');
  expect(await count('drug_info')).toBe(4000);
});
