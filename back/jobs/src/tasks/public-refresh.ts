// 공공데이터 주간 갱신(0068, 2026-12-12 사용자 결정): data.go.kr API 로 병원·약국 기본목록과 e약은요 설명을 받아 통째로 바꾼다.
// 검색은 DB 에서만 하고(0066), 이 갱신은 호스트 cron 이 일주일에 한 번 jobs 컨테이너(public:refresh, bz_jobs)를 띄워 돌리고 끝난다.
// API 프로세스 안에서 돌지 않으므로 받는 동안의 메모리·이벤트 루프 부담이 검색 요청에 닿지 않는다.
// 다 받지 못하면(중간 실패·건수 부족·요양기호 불일치) 바꾸지 않고 예전 자료를 둔다. 실패는 원인 코드만 남긴다(인증키·응답 본문은 싣지 않는다).
// 넣은 기록의 source 는 'api-<YYYYMMDD>'(한국 날짜). 배포의 파일 넣기(public-files.ts)는 이보다 오래된 파일을 다시 넣지 않는다.
// 진료과목·세부정보·질병코드·의약품 목록은 API 로 다 받을 수 없어 계속 파일 자료다.
import type { Sql } from '../sql.js';
import { inTx, insertJson, lockDataset, YKIHO_OVERLAP } from './public-files.js';

const HOSPITAL_URL = 'https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList';
const PHARMACY_URL = 'https://apis.data.go.kr/B551182/pharmacyInfoService/getParmacyBasisList';
const DRUG_URL = 'https://apis.data.go.kr/1471000/DrbEasyDrugInfoService/getDrbEasyDrugList';
const PAGE_TIMEOUT_MS = 120_000;
const TRIES = 3;
const MAX_PAGES = 3000;
/** 받은 건수가 업체가 말한 전체의 이 비율보다 적으면 덜 받은 것으로 본다 */
const COMPLETE_RATIO = 0.95;

export class PublicDataError extends Error {
  override name = 'PublicDataError';
  constructor(readonly reason: string) {
    super(`public data error: ${reason}`);
  }
}

/** page: 업체가 응답에 적은 쪽 번호(없으면 undefined) */
type Page<T> = { items: T[]; total: number; page?: number };
export type FacilityRow = {
  ykiho: string;
  kind: 'hospital' | 'pharmacy';
  name: string;
  cl_cd: string;
  cl_nm: string;
  sido_cd: string;
  emdong: string;
  address: string;
  phone: string;
  homepage: string;
  post_no: string;
  opened_on: string;
  doctors: number | null;
  lat: number | null;
  lng: number | null;
};
export type DrugInfoRow = {
  item_seq: string;
  name: string;
  company: string;
  efficacy: string;
  usage: string;
  warning: string;
  caution: string;
  interaction: string;
  side_effect: string;
  storage: string;
};

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => XML_ENTITIES[e]!)
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .trim();
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? unxml(m[1]!) : '';
};
const num = (v: string) => (v && Number.isFinite(Number(v)) ? Number(v) : null);

/** 병원·약국 응답(XML) → 기본목록 행. 키 오류 등 게이트웨이 오류는 returnReasonCode 로 온다 */
export function parseFacilityXml(xml: string, kind: 'hospital' | 'pharmacy'): Page<FacilityRow> {
  const code = tag(xml, 'resultCode') || tag(xml, 'returnReasonCode');
  if (code && code !== '00') throw new PublicDataError(`${kind}_${code}`);
  if (!/<response[\s>]/.test(xml)) throw new PublicDataError(`${kind}_format`);
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((m) => {
      const it = m[1]!;
      return {
        ykiho: tag(it, 'ykiho'),
        kind,
        name: tag(it, 'yadmNm'),
        cl_cd: tag(it, 'clCd'),
        cl_nm: tag(it, 'clCdNm'),
        sido_cd: tag(it, 'sidoCd'),
        emdong: tag(it, 'emdongNm'),
        address: tag(it, 'addr'),
        phone: tag(it, 'telno'),
        homepage: tag(it, 'hospUrl'),
        post_no: tag(it, 'postNo'),
        opened_on: tag(it, 'estbDd'),
        doctors: num(tag(it, 'drTotCnt')),
        // 업체 좌표: XPos = 경도, YPos = 위도
        lat: num(tag(it, 'YPos') || tag(it, 'yPos')),
        lng: num(tag(it, 'XPos') || tag(it, 'xPos')),
      };
    })
    .filter((f) => f.ykiho && f.name);
  return { items, total: Number(tag(xml, 'totalCount')) || items.length, page: num(tag(xml, 'pageNo')) ?? undefined };
}

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]+>/g, '').trim() : '');

/** e약은요 응답(JSON) → 설명 행. 키 오류 등은 json 을 달라고 해도 XML 오류 본문으로 온다 */
export function parseDrugBody(body: string): Page<DrugInfoRow> {
  if (body.trimStart().startsWith('<'))
    throw new PublicDataError(`drug_${tag(body, 'returnReasonCode') || tag(body, 'resultCode') || 'format'}`);
  let root: Raw;
  try {
    root = JSON.parse(body) as Raw;
  } catch {
    throw new PublicDataError('drug_format');
  }
  const header = (root.header ?? (root.response as Raw | undefined)?.header) as Raw | undefined;
  if (header?.resultCode !== undefined && header.resultCode !== '00')
    throw new PublicDataError(`drug_${String(header.resultCode)}`);
  const b = (root.body ?? (root.response as Raw | undefined)?.body) as Raw | undefined;
  if (!b) throw new PublicDataError('drug_format');
  const raw = b.items;
  const list: Raw[] = Array.isArray(raw)
    ? (raw as Raw[])
    : raw && typeof raw === 'object'
      ? ([] as Raw[]).concat(((raw as Raw).item as Raw | Raw[] | undefined) ?? [])
      : [];
  const items = list
    .map((r) => ({
      item_seq: text(String(r.itemSeq ?? '')),
      name: text(r.itemName),
      company: text(r.entpName),
      efficacy: text(r.efcyQesitm),
      usage: text(r.useMethodQesitm),
      warning: text(r.atpnWarnQesitm),
      caution: text(r.atpnQesitm),
      interaction: text(r.intrcQesitm),
      side_effect: text(r.seQesitm),
      storage: text(r.depositMethodQesitm),
    }))
    .filter((d) => d.item_seq && d.name);
  return { items, total: Number(b.totalCount) || items.length, page: num(String(b.pageNo ?? '')) ?? undefined };
}

/** 연결 실패 원인 이름(오류 메시지에는 요청 주소·인증키가 들 수 있어 쓰지 않는다) */
function networkReason(e: unknown): string {
  const err = e as { name?: unknown; cause?: { code?: unknown } } | null;
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'timeout';
  const code = err?.cause?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,30}$/.test(code) ? `network_${code}` : 'network';
}

export interface RefreshDeps {
  /** 공공데이터포털 일반 인증키(Decoding 값) */
  key: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** 한 쪽 받기. 연결 실패·5xx 는 조금 기다렸다 다시, 업체 결과 코드 오류는 바로 실패 */
async function getText(d: Required<RefreshDeps>, url: string, params: Record<string, string>): Promise<string> {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  for (let t = 1; ; t++) {
    let reason: string;
    try {
      const res = await d.fetch(u, { signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
      if (res.ok) return await res.text();
      reason = `http_${res.status}`;
      if (res.status < 500) throw new PublicDataError(reason);
    } catch (e) {
      if (e instanceof PublicDataError) throw e;
      reason = networkReason(e);
    }
    if (t >= TRIES) throw new PublicDataError(reason);
    await d.sleep(5_000 * t);
  }
}

/**
 * 목록 전체를 키로 중복을 지워 돌려준다. 업체가 바란 쪽 크기보다 적게 주면(상한) 그 크기로 다시 맞춰 처음부터 받는다.
 * 완전성은 중복을 뺀 건수로 본다: 쪽이 겹쳐 와도 받은 줄 수로는 다 받은 것처럼 보이기 때문이다.
 */
async function fetchAll<T>(
  what: string,
  page: (p: number, size: number) => Promise<Page<T>>,
  want: number,
  key: (r: T) => string,
  sleep: Required<RefreshDeps>['sleep'],
) {
  let size = want;
  const seen = new Set<string>();
  async function nonEmpty(p: number) {
    for (let attempt = 1; ; attempt++) {
      const result = await page(p, size);
      // 다른 쪽이 왔거나(쪽 번호가 다름) 이미 받은 줄만 왔으면(앞 쪽 반복) 이 쪽을 다시 받는다. 그대로 두면 이 쪽 자료가 빠져도
      // 완전성 비율(95%) 안이면 성공으로 바꿔 버린다
      const wrongPage = result.page !== undefined && result.page !== p;
      const repeated = p > 1 && result.items.length > 0 && result.items.every((r) => seen.has(key(r)));
      if (!wrongPage && !repeated && (result.items.length > 0 || (p === 1 && result.total === 0))) {
        for (const r of result.items) seen.add(key(r));
        return result;
      }
      if (attempt >= TRIES)
        throw new PublicDataError(`${what}_${wrongPage || repeated ? 'repeated_page' : 'incomplete'}`);
      await sleep(5_000 * attempt);
    }
  }
  let first = await nonEmpty(1);
  if (first.items.length > 0 && first.items.length < Math.min(size, first.total)) {
    size = first.items.length;
    seen.clear();
    first = await nonEmpty(1);
  }
  const items = [...first.items];
  const pages = Math.ceil(first.total / size);
  if (pages > MAX_PAGES) throw new PublicDataError(`${what}_too_many`);
  for (let p = 2; p <= pages; p++) {
    const r = await nonEmpty(p);
    items.push(...r.items);
  }
  const unique = [...new Map(items.map((r) => [key(r), r])).values()];
  if (unique.length < first.total * COMPLETE_RATIO) throw new PublicDataError(`${what}_incomplete`);
  return unique;
}

/** 한국 날짜 'api-YYYYMMDD' */
export const apiSource = (now: number) =>
  `api-${new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '')}`;

const record = (db: Sql, dataset: string, source: string, count: number) =>
  db.query(
    `insert into ref.public_file_import (dataset, source, imported_at, row_count, refresh_attempted_at, refresh_error)
     values ($1, $2, now(), $3, now(), null)
     on conflict (dataset) do update set source = excluded.source, imported_at = excluded.imported_at,
       row_count = excluded.row_count, refresh_attempted_at = excluded.refresh_attempted_at, refresh_error = null`,
    [dataset, source, count],
  );

/** 실패 기록: 이미 넣은 자료가 있을 때만(없는 자료에 줄을 만들면 검색이 빈 자료를 쓴다) */
const recordFailure = (db: Sql, datasets: string[], reason: string) =>
  db.query(
    `update ref.public_file_import set refresh_attempted_at = now(), refresh_error = $2 where dataset = any($1::text[])`,
    [datasets, reason.slice(0, 60)],
  );

async function refreshFacilities(db: Sql, d: Required<RefreshDeps>) {
  const list = (kind: 'hospital' | 'pharmacy') =>
    fetchAll(
      kind,
      async (p, size) =>
        parseFacilityXml(
          await getText(d, kind === 'hospital' ? HOSPITAL_URL : PHARMACY_URL, {
            serviceKey: d.key,
            pageNo: String(p),
            numOfRows: String(size),
          }),
          kind,
        ),
      1000,
      (r) => r.ykiho,
      d.sleep,
    );
  // 병원·약국 두 목록 사이의 겹침은 아래 insert 의 on conflict 가 거른다
  const hospital = await list('hospital');
  const pharmacy = await list('pharmacy');
  if (hospital.length < 10_000 || pharmacy.length < 5_000) throw new PublicDataError('facility_too_few');
  const source = apiSource(d.now());
  await inTx(db, async () => {
    await lockDataset(db, 'hospital');
    // 세부정보·진료과목은 파일 자료라 요양기호로 붙는다. 업체가 요양기호 암호화를 바꿨으면 짝이 깨지므로 바꾸지 않는다
    const cur = (await db.query<{ ykiho: string }>('select ykiho from ref.medical_facility')).rows;
    if (cur.length > 0) {
      const fresh = new Set([...hospital, ...pharmacy].map((r) => r.ykiho));
      const kept = cur.filter((r) => fresh.has(r.ykiho)).length;
      if (kept < cur.length * YKIHO_OVERLAP) throw new PublicDataError('facility_ykiho_mismatch');
    }
    await db.query('delete from ref.medical_facility');
    for (const rows of [hospital, pharmacy])
      await insertJson(
        db,
        rows,
        `insert into ref.medical_facility
           select * from jsonb_populate_recordset(null::ref.medical_facility, $1::jsonb) on conflict (ykiho) do nothing`,
      );
    await record(db, 'hospital', source, hospital.length);
    await record(db, 'pharmacy', source, pharmacy.length);
  });
  return { status: 'refreshed' as const, source, hospital: hospital.length, pharmacy: pharmacy.length };
}

async function refreshDrugInfo(db: Sql, d: Required<RefreshDeps>) {
  const rows = await fetchAll(
    'drug',
    async (p, size) =>
      parseDrugBody(
        await getText(d, DRUG_URL, { ServiceKey: d.key, pageNo: String(p), numOfRows: String(size), type: 'json' }),
      ),
    100,
    (r) => r.item_seq,
    d.sleep,
  );
  // e약은요는 공급 실적이 있는 일반의약품만이라 몇천 건이다
  if (rows.length < 1000) throw new PublicDataError('drug_too_few');
  const source = apiSource(d.now());
  await inTx(db, async () => {
    await lockDataset(db, 'drug_info');
    await db.query('delete from ref.drug_info');
    await insertJson(
      db,
      rows,
      `insert into ref.drug_info
         select * from jsonb_populate_recordset(null::ref.drug_info, $1::jsonb) on conflict do nothing`,
    );
    await record(db, 'drug_info', source, rows.length);
  });
  return { status: 'refreshed' as const, source, drug_info: rows.length };
}

export type RefreshResult =
  ({ status: 'refreshed'; source: string } & Record<string, number | string>) | { status: 'failed'; reason: string };
export type RefreshReport = { facility: RefreshResult; drug_info: RefreshResult };

/** 자료마다 따로 받고 바꾼다. 한쪽이 실패해도 다른 쪽은 진행한다 */
export async function refreshPublicData(db: Sql, deps: RefreshDeps): Promise<RefreshReport> {
  const d: Required<RefreshDeps> = {
    key: deps.key,
    fetch: deps.fetch ?? fetch,
    now: deps.now ?? Date.now,
    sleep: deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
  };
  const run = async (datasets: string[], fn: () => Promise<RefreshResult>): Promise<RefreshResult> => {
    try {
      return await fn();
    } catch (e) {
      const reason = e instanceof PublicDataError ? e.reason : `error_${(e as Error)?.name ?? 'unknown'}`;
      await recordFailure(db, datasets, reason).catch(() => undefined);
      return { status: 'failed', reason };
    }
  };
  return {
    facility: await run(['hospital', 'pharmacy'], () => refreshFacilities(db, d)),
    drug_info: await run(['drug_info'], () => refreshDrugInfo(db, d)),
  };
}
