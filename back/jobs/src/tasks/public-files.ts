// 공공데이터 파일 자료 넣기: data/public-reference/ 아래
//  · hira-<기준월>/ 병원 세부정보·교통·전문병원(0062)
//  · kcd-<기준일>/ 질병코드(상병마스터, 0063)
//  · dept-<기준월>/ 병원 진료과목(0064). 거르기용 코드 표와 보일 원문을 바꾼다
//  · drug-<기준일>/ 의약품 제품 목록(0064)
//  · facility-<기준월>/ 병원·약국 기본목록(0065). 기록은 hospital·pharmacy 두 줄로 남긴다
//  · easy-<기준일>/ e약은요 약 설명(0067). 사람이 한 번 받아 둔 파일이다
// 검색(API)은 ref.public_file_import 에 기록된 자료만 쓴다. 병원·약국 기본목록과 e약은요는 주간 갱신(public-refresh.ts, 0068)이
// data.go.kr 에서 받아 source 'api-<YYYYMMDD>' 로 바꾼다. 그보다 오래된 파일은 다시 넣지 않는다(새 파일이 더 최근이면 넣는다).
// seed:import 가 함께 돌린다(마이그레이터 연결, ref 쓰기는 앱 역할에 없다). 종류마다 가장 최근 폴더 하나만 보고,
// DB 에 넣은 폴더 이름과 같으면 건너뛴다. 다르면 한 트랜잭션에서 통째로 바꾼다(도중 실패면 예전 자료 그대로).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { departmentCode } from '@inzent/shared';
import type { Sql } from '../sql.js';

export const PUBLIC_REFERENCE_DIR = 'public-reference';
const SOURCES = {
  hira_detail: /^hira-\d{4}-\d{2}$/,
  disease: /^kcd-\d{8}$/,
  hospital_dept: /^dept-\d{4}-\d{2}$/,
  drug_product: /^drug-\d{8}$/,
  facility: /^facility-\d{4}-\d{2}$/,
  drug_info: /^easy-\d{8}$/,
} as const;
type FileDataset = keyof typeof SOURCES;
/** ref.public_file_import 에 남기는 이름(기본목록은 hospital·pharmacy 두 줄로 남기고 그 hospital 로 찾는다) */
const RECORDED_AS: Record<FileDataset, string> = {
  hira_detail: 'hira_detail',
  disease: 'disease',
  hospital_dept: 'hospital_dept',
  drug_product: 'drug_product',
  facility: 'hospital',
  drug_info: 'drug_info',
};
const BATCH = 2000;
/** 지금 기본목록의 요양기호 중 새 파일에 있는 비율이 이보다 낮으면 넣지 않는다(주간 갱신과 같은 기준) */
export const YKIHO_OVERLAP = 0.8;

export type PublicFileReport =
  | { status: 'none' }
  | { status: 'unchanged'; source: string }
  | { status: 'api_newer'; source: string; current: string }
  /** 기본목록 파일의 요양기호가 지금 자료와 80% 미만으로 겹친다(세부정보·진료과목과 짝이 깨져 넣지 않는다) */
  | { status: 'ykiho_mismatch'; source: string; overlap: number }
  | ({ status: 'imported'; source: string } & Record<string, number | string>);
export type PublicFilesReport = Record<FileDataset, PublicFileReport>;

export class PublicFilesError extends Error {
  override name = 'PublicFilesError';
}

/** 그 종류의 기준월(일) 폴더 중 가장 최근 것(없으면 null) */
export function latestSource(dataDir: string, dataset: FileDataset = 'hira_detail'): string | null {
  const dir = join(dataDir, PUBLIC_REFERENCE_DIR);
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir)
    .filter((n) => SOURCES[dataset].test(n))
    .sort();
  return names.at(-1) ?? null;
}

/** 폴더·기록 이름의 기준일 'YYYYMMDD'(기준월이면 그달 1일). 모르면 '' */
export function sourceDay(source: string): string {
  const m = /-(\d{4})-?(\d{2})(\d{2})?$/.exec(source);
  return m ? `${m[1]}${m[2]}${m[3] ?? '01'}` : '';
}

function readJsonl(path: string): Record<string, unknown>[] {
  return gunzipSync(readFileSync(path))
    .toString('utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export async function insertJson(db: Sql, rows: object[], sqlText: string) {
  for (let i = 0; i < rows.length; i += BATCH) await db.query(sqlText, [JSON.stringify(rows.slice(i, i + BATCH))]);
}

export async function inTx(db: Sql, fn: () => Promise<void>) {
  await db.query('begin');
  try {
    await fn();
    await db.query('commit');
  } catch (e) {
    await db.query('rollback').catch(() => undefined);
    throw e;
  }
}

const recordImport = (db: Sql, dataset: string, source: string, count: number) =>
  db.query(
    `insert into ref.public_file_import (dataset, source, imported_at, row_count) values ($1, $2, now(), $3)
     on conflict (dataset) do update set source = excluded.source, imported_at = excluded.imported_at, row_count = excluded.row_count`,
    [dataset, source, count],
  );

export async function importPublicFiles(db: Sql, dataDir: string): Promise<PublicFilesReport> {
  return {
    hira_detail: await importOne(db, dataDir, 'hira_detail'),
    disease: await importOne(db, dataDir, 'disease'),
    hospital_dept: await importOne(db, dataDir, 'hospital_dept'),
    drug_product: await importOne(db, dataDir, 'drug_product'),
    facility: await importOne(db, dataDir, 'facility'),
    drug_info: await importOne(db, dataDir, 'drug_info'),
  };
}

/** 주간 API 갱신(public-refresh.ts)과 파일 넣기가 같은 자료를 바꿀 때 서로 기다리게 하는 잠금(트랜잭션 끝까지) */
export const lockDataset = (db: Sql, dataset: string) =>
  db.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [`bz:public-data:${dataset}`]);

async function currentSource(db: Sql, dataset: FileDataset): Promise<string | undefined> {
  return (
    await db.query<{ source: string }>(`select source from ref.public_file_import where dataset = $1`, [
      RECORDED_AS[dataset],
    ])
  ).rows[0]?.source;
}

/** 넣지 않을 이유가 있으면 그 결과, 넣어야 하면 null */
function skipReason(cur: string | undefined, source: string): PublicFileReport | null {
  if (cur === source) return { status: 'unchanged', source };
  // 주간 API 갱신이 넣은 자료가 이 파일보다 최근이면 그대로 둔다(배포마다 옛 파일로 되돌리지 않게)
  if (cur?.startsWith('api-') && sourceDay(cur) >= sourceDay(source))
    return { status: 'api_newer', source, current: cur };
  return null;
}

/** 바꾸는 트랜잭션 안에서 잠그고 다시 본다: 처음 본 뒤 주간 갱신이 더 새 자료를 넣었으면 덮지 않는다 */
type Guard = () => Promise<PublicFileReport | null>;

async function importOne(db: Sql, dataDir: string, dataset: FileDataset): Promise<PublicFileReport> {
  const source = latestSource(dataDir, dataset);
  if (!source) return { status: 'none' };
  const skip = skipReason(await currentSource(db, dataset), source);
  if (skip) return skip;
  const guard: Guard = async () => {
    await lockDataset(db, RECORDED_AS[dataset]);
    return skipReason(await currentSource(db, dataset), source);
  };
  const dir = join(dataDir, PUBLIC_REFERENCE_DIR, source);
  switch (dataset) {
    case 'disease':
      return importDiseases(db, dir, source);
    case 'hospital_dept':
      return importDepts(db, dir, source);
    case 'drug_product':
      return importDrugs(db, dir, source);
    case 'hira_detail':
      return importDetail(db, dir, source);
    case 'facility':
      return importFacilities(db, dir, source, guard);
    case 'drug_info':
      return importDrugInfo(db, dir, source, guard);
  }
}

async function importFacilities(db: Sql, dir: string, source: string, guard: Guard): Promise<PublicFileReport> {
  const read = (kind: 'hospital' | 'pharmacy') =>
    readJsonl(join(dir, `${kind}.jsonl.gz`)).map((r) => ({
      ykiho: str(r.ykiho),
      kind,
      name: str(r.name),
      cl_cd: str(r.clCd),
      cl_nm: str(r.clNm),
      sido_cd: str(r.sidoCd),
      emdong: str(r.emdong),
      address: str(r.address),
      phone: str(r.phone),
      homepage: str(r.homepage),
      post_no: str(r.postNo),
      opened_on: str(r.openedOn),
      doctors: typeof r.doctors === 'number' ? r.doctors : null,
      lat: typeof r.lat === 'number' ? r.lat : null,
      lng: typeof r.lng === 'number' ? r.lng : null,
    }));
  const hospital = read('hospital');
  const pharmacy = read('pharmacy');
  if ([...hospital, ...pharmacy].some((r) => !r.ykiho || !r.name))
    throw new PublicFilesError(`${source}: 요양기호·이름이 빈 줄이 있다`);
  if (hospital.length < 10_000 || pharmacy.length < 5_000)
    throw new PublicFilesError(`${source}: 병원 ${hospital.length}곳·약국 ${pharmacy.length}곳뿐이다`);
  let skipped: PublicFileReport | null = null;
  await inTx(db, async () => {
    skipped = await guard();
    if (skipped) return;
    // 세부정보·진료과목 파일은 요양기호로 붙는다. 지금 자료(주간 API 갱신분 포함)와 짝이 깨지는 파일은 넣지 않는다
    const cur = (await db.query<{ ykiho: string }>('select ykiho from ref.medical_facility')).rows;
    if (cur.length > 0) {
      const fresh = new Set([...hospital, ...pharmacy].map((r) => r.ykiho));
      const overlap = cur.filter((r) => fresh.has(r.ykiho)).length / cur.length;
      if (overlap < YKIHO_OVERLAP) {
        skipped = { status: 'ykiho_mismatch', source, overlap: Math.round(overlap * 1000) / 1000 };
        return;
      }
    }
    await db.query('delete from ref.medical_facility');
    for (const rows of [hospital, pharmacy])
      await insertJson(
        db,
        rows,
        `insert into ref.medical_facility
           select * from jsonb_populate_recordset(null::ref.medical_facility, $1::jsonb) on conflict (ykiho) do nothing`,
      );
    await recordImport(db, 'hospital', source, hospital.length);
    await recordImport(db, 'pharmacy', source, pharmacy.length);
  });
  if (skipped) return skipped;
  return { status: 'imported', source, hospital: hospital.length, pharmacy: pharmacy.length };
}

async function importDepts(db: Sql, dir: string, source: string): Promise<PublicFileReport> {
  const rows = readJsonl(join(dir, 'dept.jsonl.gz')).map((r) => ({ ykiho: str(r.ykiho), subjects: str(r.subjects) }));
  if (rows.some((r) => !r.ykiho || !r.subjects)) throw new PublicFilesError(`${source}: 요양기호·과목이 빈 줄이 있다`);
  if (rows.length < 10_000) throw new PublicFilesError(`${source}: 병원이 ${rows.length}곳뿐이다`);
  // 거르기용(과목 코드). 코드표에 없는 이름(치과 등)은 원문에만 남는다
  const codes = new Map<string, { dept: string; ykiho: string }>();
  for (const r of rows)
    for (const part of r.subjects.split('|')) {
      const code = departmentCode(part.replace(/\(\d+\)$/, ''));
      if (code) codes.set(`${code}|${r.ykiho}`, { dept: code, ykiho: r.ykiho });
    }
  const depts = [...codes.values()];
  await inTx(db, async () => {
    await db.query('delete from ref.medical_facility_subject');
    await db.query('delete from ref.medical_facility_dept');
    await insertJson(
      db,
      rows,
      `insert into ref.medical_facility_subject
         select * from jsonb_populate_recordset(null::ref.medical_facility_subject, $1::jsonb) on conflict do nothing`,
    );
    await insertJson(
      db,
      depts,
      `insert into ref.medical_facility_dept
         select * from jsonb_populate_recordset(null::ref.medical_facility_dept, $1::jsonb) on conflict do nothing`,
    );
    await recordImport(db, 'hospital_dept', source, rows.length);
  });
  return { status: 'imported', source, hospitals: rows.length, depts: depts.length };
}

async function importDrugs(db: Sql, dir: string, source: string): Promise<PublicFileReport> {
  const rows = readJsonl(join(dir, 'drug.jsonl.gz')).map((r) => ({
    item_seq: str(r.itemSeq),
    name: str(r.name),
    company: str(r.company),
    rx_type: str(r.rxType),
    form: str(r.form),
    atc: str(r.atc),
  }));
  if (rows.some((r) => !r.item_seq || !r.name)) throw new PublicFilesError(`${source}: 코드·이름이 빈 줄이 있다`);
  if (rows.length < 10_000) throw new PublicFilesError(`${source}: 약이 ${rows.length}개뿐이다`);
  await inTx(db, async () => {
    await db.query('delete from ref.drug_product');
    await insertJson(
      db,
      rows,
      `insert into ref.drug_product
         select * from jsonb_populate_recordset(null::ref.drug_product, $1::jsonb) on conflict do nothing`,
    );
    await recordImport(db, 'drug_product', source, rows.length);
  });
  return { status: 'imported', source, drug: rows.length };
}

async function importDrugInfo(db: Sql, dir: string, source: string, guard: Guard): Promise<PublicFileReport> {
  const rows = readJsonl(join(dir, 'drug_info.jsonl.gz')).map((r) => ({
    item_seq: str(r.itemSeq),
    name: str(r.name),
    company: str(r.company),
    efficacy: str(r.efficacy),
    usage: str(r.usage),
    warning: str(r.warning),
    caution: str(r.caution),
    interaction: str(r.interaction),
    side_effect: str(r.sideEffect),
    storage: str(r.storage),
  }));
  if (rows.some((r) => !r.item_seq || !r.name)) throw new PublicFilesError(`${source}: 코드·이름이 빈 줄이 있다`);
  // e약은요는 공급 실적이 있는 일반의약품만이라 몇천 건이다
  if (rows.length < 1000) throw new PublicFilesError(`${source}: 약 설명이 ${rows.length}개뿐이다`);
  let skipped: PublicFileReport | null = null;
  await inTx(db, async () => {
    skipped = await guard();
    if (skipped) return;
    await db.query('delete from ref.drug_info');
    await insertJson(
      db,
      rows,
      `insert into ref.drug_info
         select * from jsonb_populate_recordset(null::ref.drug_info, $1::jsonb) on conflict do nothing`,
    );
    await recordImport(db, 'drug_info', source, rows.length);
  });
  if (skipped) return skipped;
  return { status: 'imported', source, drug_info: rows.length };
}

async function importDiseases(db: Sql, dir: string, source: string): Promise<PublicFileReport> {
  const rows = readJsonl(join(dir, 'disease.jsonl.gz')).map((r) => ({
    code: str(r.code),
    name: str(r.name),
    aliases: str(r.aliases),
  }));
  if (rows.some((r) => !/^[A-Z][0-9A-Z]{2,6}$/.test(r.code) || !r.name))
    throw new PublicFilesError(`${source}: 코드·이름이 이상한 줄이 있다`);
  // KCD 는 4만 개가 넘는다. 훨씬 적으면 잘못 만든 파일이라 넣지 않는다
  if (rows.length < 10_000) throw new PublicFilesError(`${source}: 질병코드가 ${rows.length}개뿐이다`);
  await inTx(db, async () => {
    await db.query('delete from ref.disease_code');
    await insertJson(
      db,
      rows,
      `insert into ref.disease_code (code, name, aliases)
         select * from jsonb_to_recordset($1::jsonb) as x(code text, name text, aliases text) on conflict (code) do nothing`,
    );
    await recordImport(db, 'disease', source, rows.length);
  });
  return { status: 'imported', source, disease: rows.length };
}

async function importDetail(db: Sql, dir: string, source: string): Promise<PublicFileReport> {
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

  await inTx(db, async () => {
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
    await recordImport(db, 'hira_detail', source, detail.length);
  });
  return { status: 'imported', source, detail: detail.length, transit: transit.length, specialty: specialty.length };
}
