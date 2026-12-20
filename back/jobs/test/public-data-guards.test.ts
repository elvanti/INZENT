import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { importPublicFiles } from '../src/tasks/public-files';
import { refreshPublicData } from '../src/tasks/public-refresh';
import type { Sql } from '../src/sql';

// 공공데이터 갱신·파일 넣기 보호: 반복된 쪽, 파일 넣기와 주간 갱신의 경합, 요양기호가 어긋난 기본목록 파일
vi.setConfig({ testTimeout: 120000 });
let pg: PGlite;
beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
}, 180000);
afterAll(async () => {
  await pg?.close();
});
beforeEach(async () => {
  await pg.query('delete from ref.medical_facility');
  await pg.query('delete from ref.drug_info');
  await pg.query('delete from ref.public_file_import');
});
const now = () => Date.UTC(2026, 11, 19);
const summary = async (dataset: string) =>
  (await pg.query('select source,row_count,refresh_error from ref.public_file_import where dataset=$1', [dataset]))
    .rows[0];
const update = async (repeat = false) => {
  const fetcher = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (!url.pathname.includes('DrbEasyDrug')) return new Response('가짜 응답', { status: 400 });
    const asked = Number(url.searchParams.get('pageNo'));
    const pageNo = repeat && asked === 39 ? 38 : asked;
    const items = Array.from({ length: 100 }, (_, i) => ({
      itemSeq: String(200000000 + (pageNo - 1) * 100 + i),
      itemName: '가상 제약',
    }));
    return new Response(
      JSON.stringify({ header: { resultCode: '00' }, body: { items, pageNo, numOfRows: 100, totalCount: 4000 } }),
    );
  };
  const report = await refreshPublicData(pg, {
    key: 'fake-key',
    now,
    fetch: fetcher as typeof fetch,
    sleep: async () => {},
  });
  return report.drug_info;
};

it('39쪽 자리에 38쪽이 반복되면 다시 받고, 계속 반복되면 바꾸지 않는다(기존 자료 유지·원인 기록)', async () => {
  expect(await update()).toMatchObject({ status: 'refreshed', drug_info: 4000 });
  const count39 = async () =>
    (await pg.query("select count(*)::int as n from ref.drug_info where item_seq between '200003800' and '200003899'"))
      .rows;
  expect(await count39()).toEqual([{ n: 100 }]);
  const again = await update(true);
  expect(again).toEqual({ status: 'failed', reason: 'drug_repeated_page' });
  expect(await count39()).toEqual([{ n: 100 }]);
  expect(await summary('drug_info')).toMatchObject({ row_count: 4000, refresh_error: 'drug_repeated_page' });
});

const write = (root: string, source: string, file: string, rows: object[]) => {
  const dir = join(root, 'public-reference', source);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file + '.jsonl.gz'), gzipSync(rows.map((r) => JSON.stringify(r)).join('\n')));
};

it('파일 버전 조회와 교체 사이에 끝난 새 API 자료를 더 오래된 파일이 덮지 않는다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'review-source-'));
  try {
    write(
      root,
      'easy-20261130',
      'drug_info',
      Array.from({ length: 1020 }, (_, i) => ({ itemSeq: String(200000000 + i), name: '지난달 가상 파일' })),
    );
    expect((await importPublicFiles(pg, root)).drug_info).toMatchObject({ status: 'imported', source: 'easy-20261130' });
    write(
      root,
      'easy-20261214',
      'drug_info',
      Array.from({ length: 1050 }, (_, i) => ({ itemSeq: String(200000000 + i), name: '가상 파일' })),
    );
    let interrupted = false;
    const db: Sql = {
      async query<T>(text: string, params?: unknown[]) {
        const result = await pg.query<T>(text, params);
        // seed:import가 기존 버전을 읽은 직후, public:refresh가 기존 자료를 교체하고 커밋한다.
        if (!interrupted && text.includes('select source from ref.public_file_import') && params?.[0] === 'drug_info') {
          interrupted = true;
          expect(await update()).toMatchObject({ status: 'refreshed', source: 'api-20261219', drug_info: 4000 });
        }
        return result;
      },
    };
    const report = await importPublicFiles(db, root);
    expect(interrupted).toBe(true);
    expect(report.drug_info).toMatchObject({ status: 'api_newer', current: 'api-20261219' });
    expect(await summary('drug_info')).toMatchObject({ source: 'api-20261219', row_count: 4000 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('주간 API 로 받은 기관과 요양기호가 80% 미만으로 겹치는 월별 파일은 넣지 않는다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'review-facility-'));
  try {
    const fetcher = async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.includes('DrbEasyDrug')) return new Response('가짜 응답', { status: 400 });
      const hospital = url.pathname.includes('Hosp');
      const p = Number(url.searchParams.get('pageNo'));
      const total = hospital ? 10000 : 5000;
      const items = Array.from(
        { length: 1000 },
        (_, i) =>
          '<item><ykiho>' + (hospital ? 'H' : 'P') + ((p - 1) * 1000 + i) + '</ykiho><yadmNm>가상 기관</yadmNm></item>',
      ).join('');
      return new Response(
        '<response><header><resultCode>00</resultCode></header><body><items>' +
          items +
          '</items><totalCount>' +
          total +
          '</totalCount></body></response>',
      );
    };
    const r = await refreshPublicData(pg, {
      key: 'fake-key',
      now,
      fetch: fetcher as typeof fetch,
      sleep: async () => {},
    });
    expect(r.facility).toMatchObject({ status: 'refreshed', hospital: 10000, pharmacy: 5000 });
    await pg.query(
      "insert into ref.medical_facility_subject(ykiho,subjects) select ykiho,'가상과목' from ref.medical_facility where kind='hospital'",
    );
    const paired = async () =>
      (
        await pg.query(
          'select count(*)::int as n from ref.medical_facility join ref.medical_facility_subject using(ykiho)',
        )
      ).rows;
    expect(await paired()).toEqual([{ n: 10000 }]);
    for (const [kind, n, prefix] of [
      ['hospital', 10000, 'X'],
      ['pharmacy', 5000, 'P'],
    ] as const)
      write(
        root,
        'facility-2027-01',
        kind,
        Array.from({ length: n }, (_, i) => ({ ykiho: prefix + i, name: '가상 기관' })),
      );
    const report = await importPublicFiles(pg, root);
    expect(report.facility).toMatchObject({ status: 'ykiho_mismatch', source: 'facility-2027-01' });
    expect(await paired()).toEqual([{ n: 10000 }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
