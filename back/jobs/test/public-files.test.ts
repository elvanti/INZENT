import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { importPublicFiles, latestSource, PublicFilesError } from '../src/tasks/public-files';

vi.setConfig({ testTimeout: 60_000 });

// 가짜 기관(요양기호도 가짜)
const HOURS = [null, ['0900', '1800'], ['0900', '1800'], ['0900', '1800'], ['0900', '1800'], ['0900', '1800'], ['0900', '1300']];
const detail = (ykiho: string, extra: object = {}) => ({
  ykiho,
  hours: HOURS,
  lunch: '13:00~14:00',
  lunchSat: '',
  reception: '',
  receptionSat: '',
  closedSun: '전부 휴진',
  closedHoliday: '휴진',
  erDay: false,
  erNight: false,
  erPhone: '',
  parkingSpaces: 10,
  parkingFee: 'free',
  parkingNote: '',
  place: '가나역 1번 출구',
  ...extra,
});

let pg: PGlite;
let root: string;
const write = (source: string, files: Record<string, object[]>) => {
  const dir = join(root, 'public-reference', source);
  mkdirSync(dir, { recursive: true });
  for (const [name, rows] of Object.entries(files))
    writeFileSync(join(dir, `${name}.jsonl.gz`), gzipSync(rows.map((r) => JSON.stringify(r)).join('\n') + '\n'));
};
const count = async (t: string) => Number((await pg.query<{ n: number }>(`select count(*)::int n from ref.${t}`)).rows[0]!.n);

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  root = mkdtempSync(join(tmpdir(), 'pubfiles-'));
}, 180_000);
afterAll(async () => {
  await pg.close();
  rmSync(root, { recursive: true, force: true });
});

describe('공공데이터 파일 자료 넣기(0062)', () => {
  it('폴더가 없으면 아무것도 하지 않는다', async () => {
    expect(latestSource(root)).toBeNull();
    expect(await importPublicFiles(pg, root)).toEqual({
      hira_detail: { status: 'none' },
      disease: { status: 'none' },
      hospital_dept: { status: 'none' },
      drug_product: { status: 'none' },
      facility: { status: 'none' },
      drug_info: { status: 'none' },
    });
  });

  it('가장 최근 기준월을 넣고, 같은 기준월은 건너뛴다', async () => {
    write('hira-2026-06', { detail: [detail('OLD1')], transit: [], specialty: [] });
    write('hira-2026-09', {
      detail: [detail('A1'), detail('B2', { hours: null, erDay: true })],
      transit: [
        { ykiho: 'A1', mode: '지하철', route: '1호선', stop: '가나역', direction: '양방향', distance: '100m', note: '' },
        { ykiho: 'A1', mode: '시내버스', route: '10', stop: '가나정류장', direction: '', distance: '', note: '' },
      ],
      specialty: [{ ykiho: 'A1', field: '척추' }],
    });
    expect(latestSource(root)).toBe('hira-2026-09');
    expect((await importPublicFiles(pg, root)).hira_detail).toEqual({
      status: 'imported',
      source: 'hira-2026-09',
      detail: 2,
      transit: 2,
      specialty: 1,
    });
    const a = (
      await pg.query<{ hours: unknown; er_day: boolean; parking_fee: string }>(
        `select hours, er_day, parking_fee from ref.medical_facility_detail where ykiho = 'A1'`,
      )
    ).rows[0]!;
    expect(a).toEqual({ hours: HOURS, er_day: false, parking_fee: 'free' });
    expect(
      (await pg.query<{ seq: number; stop: string }>(`select seq, stop from ref.medical_facility_transit order by seq`))
        .rows,
    ).toEqual([
      { seq: 1, stop: '가나역' },
      { seq: 2, stop: '가나정류장' },
    ]);
    expect((await importPublicFiles(pg, root)).hira_detail).toEqual({ status: 'unchanged', source: 'hira-2026-09' });
  });

  it('새 기준월은 통째로 바꾸고, 잘못된 자료면 예전 자료를 그대로 둔다', async () => {
    write('hira-2026-12', { detail: [detail('C3', { hours: [['0900', '1800']] })], transit: [], specialty: [] });
    await expect(importPublicFiles(pg, root)).rejects.toThrow(PublicFilesError);
    expect(await count('medical_facility_detail')).toBe(2);

    write('hira-2026-12', { detail: [detail('C3')], transit: [], specialty: [] });
    expect((await importPublicFiles(pg, root)).hira_detail).toMatchObject({
      status: 'imported',
      source: 'hira-2026-12',
      detail: 1,
    });
    expect(await count('medical_facility_detail')).toBe(1);
    expect(await count('medical_facility_transit')).toBe(0);
    expect(await count('medical_facility_specialty')).toBe(0);
  });

  it('질병코드(kcd-<기준일>): 다른 이름과 함께 넣고 동기화 상태를 받음으로 둔다. 너무 적으면 넣지 않는다', async () => {
    write('kcd-20260101', { disease: [{ code: 'A000', name: '가짜병', aliases: '' }] });
    await expect(importPublicFiles(pg, root)).rejects.toThrow(/질병코드가 1개뿐/);
    // 가짜 코드 1만 개(A0000~)
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      code: `A${String(i).padStart(4, '0')}`,
      name: `가짜병${i}`,
      aliases: i === 0 ? '다른가짜병 / 또다른가짜병' : '',
    }));
    write('kcd-20260101', { disease: rows });
    expect((await importPublicFiles(pg, root)).disease).toEqual({
      status: 'imported',
      source: 'kcd-20260101',
      disease: 10_000,
    });
    expect(
      (await pg.query(`select name, aliases from ref.disease_code where code = 'A0000'`)).rows,
    ).toEqual([{ name: '가짜병0', aliases: '다른가짜병 / 또다른가짜병' }]);
    expect(
      (
        await pg.query<{ source: string; row_count: number }>(
          `select source, row_count from ref.public_file_import where dataset = 'disease'`,
        )
      ).rows,
    ).toEqual([{ source: 'kcd-20260101', row_count: 10_000 }]);
    expect((await importPublicFiles(pg, root)).disease).toEqual({ status: 'unchanged', source: 'kcd-20260101' });
  });

  it('진료과목(dept-<기준월>): 원문과 거르기용 코드(모르는 이름은 원문에만)를 바꾸고 넣은 자료를 기록한다', async () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      ykiho: `Y${i}`,
      subjects: i === 0 ? '내과|심장혈관흉부외과(2)|치과' : '가정의학과',
    }));
    write('dept-2026-09', { dept: rows });
    expect((await importPublicFiles(pg, root)).hospital_dept).toEqual({
      status: 'imported',
      source: 'dept-2026-09',
      hospitals: 10_000,
      depts: 10_001, // 첫 병원 2개(치과는 코드 없음) + 나머지 1개씩
    });
    expect(
      (await pg.query(`select dept from ref.medical_facility_dept where ykiho = 'Y0' order by dept`)).rows,
    ).toEqual([{ dept: '01' }, { dept: '07' }]);
    expect((await pg.query(`select subjects from ref.medical_facility_subject where ykiho = 'Y0'`)).rows).toEqual([
      { subjects: '내과|심장혈관흉부외과(2)|치과' },
    ]);
    expect(
      (await pg.query(`select source from ref.public_file_import where dataset = 'hospital_dept'`)).rows,
    ).toEqual([{ source: 'dept-2026-09' }]);
  });

  it('의약품(drug-<기준일>): 제품 목록을 넣는다', async () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      itemSeq: String(i).padStart(9, '0'),
      name: `가짜약${i}`,
      company: '가짜제약',
      rxType: '전문의약품',
      form: '정',
      atc: '',
    }));
    write('drug-20261130', { drug: rows });
    expect((await importPublicFiles(pg, root)).drug_product).toEqual({
      status: 'imported',
      source: 'drug-20261130',
      drug: 10_000,
    });
    expect(await count('drug_product')).toBe(10_000);
  });

  it('병원·약국 기본목록(facility-<기준월>): 통째로 바꾸고 hospital·pharmacy 두 줄로 기록한다', async () => {
    const fac = (ykiho: string, extra: object = {}) => ({
      ykiho,
      name: `가짜기관${ykiho}`,
      clCd: '31',
      clNm: '의원',
      sidoCd: '110000',
      emdong: '가짜동',
      address: '서울특별시 가짜구 가짜로 1',
      phone: '',
      homepage: '',
      postNo: '',
      openedOn: '20140102',
      doctors: 3,
      lat: 37.5,
      lng: 127,
      ...extra,
    });
    write('facility-2026-09', {
      hospital: Array.from({ length: 10_000 }, (_, i) => fac(`H${i}`)),
      pharmacy: Array.from({ length: 5_000 }, (_, i) => fac(`P${i}`, { clCd: '81', clNm: '약국', doctors: null })),
    });
    expect((await importPublicFiles(pg, root)).facility).toEqual({
      status: 'imported',
      source: 'facility-2026-09',
      hospital: 10_000,
      pharmacy: 5_000,
    });
    expect(
      (
        await pg.query(
          `select kind, count(*)::int n from ref.medical_facility group by kind order by kind`,
        )
      ).rows,
    ).toEqual([
      { kind: 'hospital', n: 10_000 },
      { kind: 'pharmacy', n: 5_000 },
    ]);
    expect(
      (
        await pg.query(
          `select dataset from ref.public_file_import where dataset in ('hospital', 'pharmacy') order by 1`,
        )
      ).rows,
    ).toEqual([{ dataset: 'hospital' }, { dataset: 'pharmacy' }]);
    expect((await importPublicFiles(pg, root)).facility).toEqual({ status: 'unchanged', source: 'facility-2026-09' });
  });

  it('e약은요 설명(easy-<기준일>): 통째로 바꾸고 drug_info 로 기록한다, 너무 적으면 바꾸지 않는다', async () => {
    await pg.query(`insert into ref.drug_info (item_seq, name) values ('OLD', '예전가짜약')`);
    write('easy-20261201', { drug_info: [{ itemSeq: 'X', name: '가짜' }] });
    await expect(importPublicFiles(pg, root)).rejects.toThrow(/약 설명이 1개뿐/);
    expect(await count('drug_info')).toBe(1);
    const rows = Array.from({ length: 1_000 }, (_, i) => ({
      itemSeq: `E${i}`,
      name: `가짜일반약${i}`,
      company: '가짜제약',
      efficacy: i === 0 ? '두통에 쓴다' : '',
      usage: '',
      warning: '',
      caution: '',
      interaction: '',
      sideEffect: i === 0 ? '졸릴 수 있다' : '',
      storage: '',
    }));
    write('easy-20261212', { drug_info: rows });
    expect((await importPublicFiles(pg, root)).drug_info).toEqual({
      status: 'imported',
      source: 'easy-20261212',
      drug_info: 1_000,
    });
    expect(await count('drug_info')).toBe(1_000);
    expect(
      (await pg.query(`select efficacy, side_effect from ref.drug_info where item_seq = 'E0'`)).rows,
    ).toEqual([{ efficacy: '두통에 쓴다', side_effect: '졸릴 수 있다' }]);
    expect((await importPublicFiles(pg, root)).drug_info).toEqual({ status: 'unchanged', source: 'easy-20261212' });
  });
});
