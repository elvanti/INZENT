// 공공데이터 파일 자료 넣기(0062): data/public-reference/hira-<기준월>/ 의 병원 세부정보·교통·전문병원 자료를 ref 표에 넣는다.
// seed:import 가 함께 돌린다(마이그레이터 연결, ref 쓰기는 앱 역할에 없다). 가장 최근 기준월 폴더 하나만 보고,
// DB 에 넣은 폴더 이름과 같으면 건너뛴다. 다르면 한 트랜잭션에서 통째로 바꾼다(도중 실패면 예전 자료 그대로).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Sql } from '../sql.js';

export const PUBLIC_REFERENCE_DIR = 'public-reference';
const SOURCE = /^hira-\d{4}-\d{2}$/;
const BATCH = 2000;

export type PublicFilesReport =
  | { status: 'none' }
  | { status: 'unchanged'; source: string }
  | { status: 'imported'; source: string; detail: number; transit: number; specialty: number };

export class PublicFilesError extends Error {
  override name = 'PublicFilesError';
}

/** 기준월 폴더 중 가장 최근 것(없으면 null) */
export function latestSource(dataDir: string): string | null {
  const dir = join(dataDir, PUBLIC_REFERENCE_DIR);
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir)
    .filter((n) => SOURCE.test(n))
    .sort();
  return names.at(-1) ?? null;
}

function readJsonl(path: string): Record<string, unknown>[] {
  return gunzipSync(readFileSync(path))
    .toString('utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

async function insertJson(db: Sql, rows: object[], sqlText: string) {
  for (let i = 0; i < rows.length; i += BATCH) await db.query(sqlText, [JSON.stringify(rows.slice(i, i + BATCH))]);
}

export async function importPublicFiles(db: Sql, dataDir: string): Promise<PublicFilesReport> {
  const source = latestSource(dataDir);
  if (!source) return { status: 'none' };
  const cur = (
    await db.query<{ source: string }>(`select source from ref.public_file_import where dataset = 'hira_detail'`)
  ).rows[0];
  if (cur?.source === source) return { status: 'unchanged', source };

  const dir = join(dataDir, PUBLIC_REFERENCE_DIR, source);
  const detail = readJsonl(join(dir, 'detail.jsonl.gz')).map((r) => {
    const hours = r.hours;
    if (hours !== null && !(Array.isArray(hours) && hours.length === 7))
      throw new PublicFilesError(`${source}/detail: 진료시간은 7칸이어야 한다(${str(r.ykiho).slice(0, 12)}…)`);
    return {
      ykiho: str(r.ykiho),
      hours,
      lunch: str(r.lunch),
      lunch_sat: str(r.lunchSat),
      reception: str(r.reception),
      reception_sat: str(r.receptionSat),
      closed_sun: str(r.closedSun),
      closed_holiday: str(r.closedHoliday),
      er_day: r.erDay === true,
      er_night: r.erNight === true,
      er_phone: str(r.erPhone),
      parking_spaces: typeof r.parkingSpaces === 'number' ? r.parkingSpaces : null,
      parking_fee: r.parkingFee === 'paid' || r.parkingFee === 'free' ? r.parkingFee : null,
      parking_note: str(r.parkingNote),
      place: str(r.place),
    };
  });
  const seq = new Map<string, number>();
  const transit = readJsonl(join(dir, 'transit.jsonl.gz')).map((r) => {
    const ykiho = str(r.ykiho);
    const n = (seq.get(ykiho) ?? 0) + 1;
    seq.set(ykiho, n);
    return {
      ykiho,
      seq: n,
      mode: str(r.mode),
      route: str(r.route),
      stop: str(r.stop),
      direction: str(r.direction),
      distance: str(r.distance),
      note: str(r.note),
    };
  });
  const specialty = readJsonl(join(dir, 'specialty.jsonl.gz')).map((r) => ({
    ykiho: str(r.ykiho),
    field: str(r.field),
  }));
  if (detail.some((r) => !r.ykiho) || transit.some((r) => !r.ykiho) || specialty.some((r) => !r.ykiho || !r.field))
    throw new PublicFilesError(`${source}: 요양기호가 빈 줄이 있다`);

  await db.query('begin');
  try {
    await db.query('delete from ref.medical_facility_detail');
    await db.query('delete from ref.medical_facility_transit');
    await db.query('delete from ref.medical_facility_specialty');
    await insertJson(
      db,
      detail,
      `insert into ref.medical_facility_detail
         select * from jsonb_populate_recordset(null::ref.medical_facility_detail, $1::jsonb)`,
    );
    await insertJson(
      db,
      transit,
      `insert into ref.medical_facility_transit
         select * from jsonb_populate_recordset(null::ref.medical_facility_transit, $1::jsonb)`,
    );
    await insertJson(
      db,
      specialty,
      `insert into ref.medical_facility_specialty
         select * from jsonb_populate_recordset(null::ref.medical_facility_specialty, $1::jsonb)
         on conflict do nothing`,
    );
    await db.query(
      `insert into ref.public_file_import (dataset, source, imported_at, row_count) values ('hira_detail', $1, now(), $2)
       on conflict (dataset) do update set source = excluded.source, imported_at = excluded.imported_at, row_count = excluded.row_count`,
      [source, detail.length],
    );
    await db.query('commit');
  } catch (e) {
    await db.query('rollback').catch(() => undefined);
    throw e;
  }
  return { status: 'imported', source, detail: detail.length, transit: transit.length, specialty: specialty.length };
}
