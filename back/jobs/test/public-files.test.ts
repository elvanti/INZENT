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
});
afterAll(async () => {
  await pg.close();
  rmSync(root, { recursive: true, force: true });
});

describe('공공데이터 파일 자료 넣기(0062)', () => {
  it('폴더가 없으면 아무것도 하지 않는다', async () => {
    expect(latestSource(root)).toBeNull();
    expect(await importPublicFiles(pg, root)).toEqual({ hira_detail: { status: 'none' }, disease: { status: 'none' } });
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
        await pg.query<{ synced: boolean; row_count: number }>(
          `select synced_at is not null as synced, row_count from ref.public_data_sync where dataset = 'disease'`,
        )
      ).rows,
    ).toEqual([{ synced: true, row_count: 10_000 }]);
    expect((await importPublicFiles(pg, root)).disease).toEqual({ status: 'unchanged', source: 'kcd-20260101' });
  });
});
