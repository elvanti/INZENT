// 공공데이터 검색 자료(심평원·식약처 파일 → seed:import, 0061~0065)의 DB 검색.
// 자료는 누구나 받는 공공 자료라 테넌트 없이(anon 트랜잭션, bz_app 읽기 전용) 찾는다. 외부 API 는 부르지 않는다.
import { sql, type SQL } from 'drizzle-orm';
import { emdongCandidates, parseSubjects, type DepartmentSubject } from '@inzent/shared';
import { rowsOf, type Tx } from '../../db.js';
import {
  PAGE_SIZE,
  looksLikeKcd,
  type DiseaseHit,
  type DrugHit,
  type FacilityHit,
  type FacilityQuery,
  type SearchPage,
} from './types.js';

/** 파일로 넣는 자료(ref.public_file_import 의 dataset) */
export const FILE_DATASETS = [
  'hospital',
  'pharmacy',
  'hospital_dept',
  'hira_detail',
  'disease',
  'drug_product',
  'drug_info',
] as const;
export type FileDataset = (typeof FILE_DATASETS)[number];

/** 넣어 둔 자료 이름들(이 자료로 검색할 수 있다) */
export async function loadedDatasets(tx: Tx): Promise<Set<FileDataset>> {
  const rows = rowsOf<{ dataset: FileDataset }>(await tx.execute(sql`select dataset from ref.public_file_import`));
  return new Set(rows.map((r) => r.dataset));
}

export type FileStatus = { dataset: FileDataset; source: string; importedAt: string; rowCount: number };
/** 자료별 기준(폴더 이름 = 원본 기준월·일)과 넣은 때(화면에 자료 기준을 보이려고) */
export async function fileStatus(tx: Tx): Promise<FileStatus[]> {
  return rowsOf<FileStatus>(
    await tx.execute(sql`select dataset, source, to_char(imported_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "importedAt",
                                row_count as "rowCount"
                           from ref.public_file_import order by dataset`),
  );
}

/** LIKE 의 %·_·\ 를 글자로 */
const likeText = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
const offsetOf = (page: number) => (page - 1) * PAGE_SIZE;
/** count(*) over () 로 받은 전체 건수를 떼어 낸다 */
function pageOf<T>(rows: (T & { total: string | number })[]): SearchPage<T> {
  const items = rows.map((r) => {
    const { total, ...rest } = r;
    void total;
    return rest as T;
  });
  return { items, total: rows[0] ? Number(rows[0].total) : 0 };
}

const EARTH_M = 6_371_000;
/** 위도 1도의 길이(m). 네모 범위도 거리 계산과 같은 지구 반지름을 써야 가장자리가 빠지지 않는다 */
const M_PER_DEG = (EARTH_M * Math.PI) / 180;
/** 두 점 사이 거리(m, 하버사인). 좌표가 없는 곳은 NULL */
const distanceSql = (lat: number, lng: number) =>
  sql`(${EARTH_M} * 2 * asin(sqrt(power(sin(radians(f.lat - ${lat}) / 2), 2)
        + cos(radians(${lat})) * cos(radians(f.lat)) * power(sin(radians(f.lng - ${lng}) / 2), 2))))`;

export async function searchFacilities(
  tx: Tx,
  what: 'hospital' | 'pharmacy',
  q: FacilityQuery,
): Promise<SearchPage<FacilityHit>> {
  const where: SQL[] = [sql`f.kind = ${what}`];
  if (q.name) where.push(sql`f.name ilike ${likeText(q.name.trim())} escape '\\'`);
  if (q.sido) where.push(sql`f.sido_cd = ${q.sido}`);
  if (q.emdong) {
    // 자료가 법정동(역삼동)일 때도, 번호째 이름(대저1동)일 때도 찾는다
    const names = emdongCandidates(q.emdong);
    where.push(
      sql`f.emdong in (${sql.join(
        names.map((n) => sql`${n}`),
        sql`, `,
      )})`,
    );
  }
  if (what === 'hospital' && q.kind) where.push(sql`f.cl_cd = ${q.kind}`);
  if (what === 'hospital' && q.dept)
    where.push(sql`exists (select 1 from ref.medical_facility_dept d where d.dept = ${q.dept} and d.ykiho = f.ykiho)`);
  const near = q.near;
  let distance = sql`null::float8`;
  if (near) {
    // 먼저 네모 범위로 줄이고(색인) 그 안에서 실제 거리로 거른다
    const dLat = near.radius / M_PER_DEG;
    // 경도 폭은 극에 가까운 가장자리 위도에서 가장 넓다
    const edge = Math.min(Math.abs(near.lat) + dLat, 89);
    const dLng = near.radius / (M_PER_DEG * Math.cos((edge * Math.PI) / 180));
    distance = distanceSql(near.lat, near.lng);
    where.push(sql`f.lat between ${near.lat - dLat} and ${near.lat + dLat}`);
    where.push(sql`f.lng between ${near.lng - dLng} and ${near.lng + dLng}`);
    where.push(sql`${distance} <= ${near.radius}`);
  }
  const rows = rowsOf<FacilityHit & { total: string }>(
    await tx.execute(sql`
      select f.ykiho as id, f.name, f.cl_nm as kind, f.address, f.phone, f.homepage, f.post_no as "postNo",
             f.opened_on as "openedOn", f.doctors, round(${distance})::int as distance, count(*) over () as total
        from ref.medical_facility f
       where ${sql.join(where, sql` and `)}
       order by ${near ? sql`${distance}` : sql`f.name`}, f.ykiho
       limit ${PAGE_SIZE} offset ${offsetOf(q.page)}`),
  );
  return pageOf(rows);
}

export type OpeningHours = { open: string; close: string } | null;
export type TransitInfo = {
  mode: string;
  route: string;
  stop: string;
  direction: string;
  distance: string;
  note: string;
};
export type FacilityDetail = {
  /** 요일별(0=일요일) 진료시간 'HHMM'. 모르는 날은 null, 전부 모르면 null */
  hours: OpeningHours[] | null;
  lunch: string;
  lunchSat: string;
  reception: string;
  receptionSat: string;
  closedSun: string;
  closedHoliday: string;
  emergencyDay: boolean;
  emergencyNight: boolean;
  emergencyPhone: string;
  parkingSpaces: number | null;
  parkingFee: 'paid' | 'free' | null;
  parkingNote: string;
  place: string;
};
export type FacilityExtras = {
  detail: FacilityDetail | null;
  transit: TransitInfo[];
  specialties: string[];
  /** 진료과목과 전문의 수(0064 진료과목 파일) */
  subjects: DepartmentSubject[];
};

/**
 * 검색 결과 기관들의 세부정보·교통·전문병원 분야(0062 파일 자료). 기본목록과 요양기호로만 잇는다
 * (실시간 API 로 찾은 결과에도 붙인다). 자료가 없는 기관은 detail null·교통·분야 빈 목록.
 */
export async function facilityExtras(tx: Tx, ids: string[]): Promise<Map<string, FacilityExtras>> {
  const out = new Map<string, FacilityExtras>(
    ids.map((id) => [id, { detail: null, transit: [], specialties: [], subjects: [] }]),
  );
  if (!ids.length) return out;
  const list = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  const details = rowsOf<Omit<FacilityDetail, 'hours'> & { ykiho: string; hours: unknown }>(
    await tx.execute(sql`
      select ykiho, hours, lunch, lunch_sat as "lunchSat", reception, reception_sat as "receptionSat",
             closed_sun as "closedSun", closed_holiday as "closedHoliday", er_day as "emergencyDay",
             er_night as "emergencyNight", er_phone as "emergencyPhone", parking_spaces as "parkingSpaces",
             parking_fee as "parkingFee", parking_note as "parkingNote", place
        from ref.medical_facility_detail where ykiho in (${list})`),
  );
  const transit = rowsOf<TransitInfo & { ykiho: string }>(
    await tx.execute(sql`
      select ykiho, mode, route, stop, direction, distance, note
        from ref.medical_facility_transit where ykiho in (${list}) order by ykiho, seq`),
  );
  const fields = rowsOf<{ ykiho: string; field: string }>(
    await tx.execute(sql`
      select ykiho, field from ref.medical_facility_specialty where ykiho in (${list}) order by ykiho, field`),
  );
  const subjects = rowsOf<{ ykiho: string; subjects: string }>(
    await tx.execute(sql`select ykiho, subjects from ref.medical_facility_subject where ykiho in (${list})`),
  );
  const hoursOf = (v: unknown): OpeningHours[] | null =>
    Array.isArray(v) && v.length === 7
      ? v.map((d) =>
          Array.isArray(d) && typeof d[0] === 'string' && typeof d[1] === 'string' ? { open: d[0], close: d[1] } : null,
        )
      : null;
  for (const { ykiho, hours, ...rest } of details) {
    const e = out.get(ykiho);
    if (e) e.detail = { ...rest, hours: hoursOf(hours) };
  }
  for (const { ykiho, ...t } of transit) out.get(ykiho)?.transit.push(t);
  for (const { ykiho, field } of fields) out.get(ykiho)?.specialties.push(field);
  for (const r of subjects) {
    const e = out.get(r.ykiho);
    if (e) e.subjects = parseSubjects(r.subjects);
  }
  return out;
}

export type DrugProductHit = DrugHit & { rxType: string; form: string; atc: string };
/**
 * 제품 목록(0064, 처방약 포함)에서 이름 일부로 찾고, e약은요 설명(같은 품목기준코드)이 있으면 붙인다.
 * 설명이 있는 약을 먼저 보인다(일반의약품 설명을 찾는 사람이 많다).
 */
export async function searchDrugProducts(tx: Tx, query: string, page: number): Promise<SearchPage<DrugProductHit>> {
  const rows = rowsOf<DrugProductHit & { total: string }>(
    await tx.execute(sql`
      select p.item_seq as "itemSeq", p.name, p.company, p.rx_type as "rxType", p.form, p.atc,
             coalesce(d.efficacy, '') as efficacy, coalesce(d.usage, '') as usage, coalesce(d.warning, '') as warning,
             coalesce(d.caution, '') as caution, coalesce(d.interaction, '') as interaction,
             coalesce(d.side_effect, '') as "sideEffect", coalesce(d.storage, '') as storage, count(*) over () as total
        from ref.drug_product p left join ref.drug_info d on d.item_seq = p.item_seq
       where p.name ilike ${likeText(query.trim())} escape '\\'
       order by (d.item_seq is null), p.name, p.item_seq
       limit ${PAGE_SIZE} offset ${offsetOf(page)}`),
  );
  return pageOf(rows);
}

/** 코드 모양(I10, k35.8)이면 코드 앞부분, 아니면 이름 일부로 찾는다(실시간 검색과 같은 규칙) */
export async function searchDiseases(tx: Tx, query: string, page: number): Promise<SearchPage<DiseaseHit>> {
  const byCode = looksLikeKcd(query);
  const cond = byCode
    ? sql`code like ${`${query.trim().toUpperCase().replace('.', '')}%`}`
    : sql`(name ilike ${likeText(query.trim())} escape '\\' or aliases ilike ${likeText(query.trim())} escape '\\')`;
  const rows = rowsOf<DiseaseHit & { total: string }>(
    await tx.execute(sql`
      select code, name, aliases, count(*) over () as total from ref.disease_code where ${cond}
       order by code limit ${PAGE_SIZE} offset ${offsetOf(page)}`),
  );
  return pageOf(rows);
}
