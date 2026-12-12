// 공공데이터 검색 자료 동기화: 업체 API 를 쪽마다 불러 전부 받은 뒤 한 트랜잭션으로 바꾼다.
// 다 받지 못하면(중간 실패·건수 부족) 바꾸지 않고 예전 자료를 그대로 둔다. 검색어·고객 정보와는 상관없는 공공 자료다.
import { HIRA_DEPARTMENTS } from '@inzent/shared';
import type { DbRunner } from '../../db.js';
import {
  PublicDataError,
  type DiseaseHit,
  type PublicDataClient,
  type SearchPage,
} from '../../adapters/public-data/data-go-kr.js';
import {
  claim,
  DATASETS,
  markDone,
  markFailed,
  replaceDepts,
  replaceDiseases,
  replaceDrugs,
  replaceFacilities,
  type Dataset,
} from './store.js';

/** 자료를 다시 받는 주기 */
export const SYNC_MAX_AGE_MS = 7 * 24 * 3600_000;
/** 받은 건수가 업체가 말한 전체의 이 비율보다 적으면 덜 받은 것으로 본다 */
const COMPLETE_RATIO = 0.95;
const MAX_PAGES = 3000;

/**
 * 한 목록을 처음부터 끝까지 받는다. 업체가 바란 쪽 크기보다 적게 주면(상한) 그 크기로 다시 맞춰 처음부터 받는다.
 * 전체 건수의 95% 를 못 받으면 PublicDataError('<what>_incomplete').
 */
export async function fetchAll<T>(
  what: string,
  page: (p: number, size: number) => Promise<SearchPage<T>>,
  want: number,
): Promise<T[]> {
  let size = want;
  let first = await page(1, size);
  if (first.items.length > 0 && first.items.length < Math.min(size, first.total)) {
    size = first.items.length;
    first = await page(1, size);
  }
  const items = [...first.items];
  const pages = Math.ceil(first.total / size);
  if (pages > MAX_PAGES) throw new PublicDataError(`${what}_too_many`);
  for (let p = 2; p <= pages; p++) {
    const r = await page(p, size);
    if (r.items.length === 0) break;
    items.push(...r.items);
  }
  if (items.length < first.total * COMPLETE_RATIO) throw new PublicDataError(`${what}_incomplete`);
  return items;
}

const uniqueBy = <T>(rows: T[], key: (r: T) => string) => [...new Map(rows.map((r) => [key(r), r])).values()];

/** 질병 코드: 첫 글자(A~Z)·3단/4단으로 나눠 받는다. 업체가 코드 앞부분으로 찾으므로 첫 글자가 맞는 것만 남긴다 */
async function fetchDiseases(client: PublicDataClient): Promise<DiseaseHit[]> {
  const all: DiseaseHit[] = [];
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    for (const t of ['1', '2'] as const) {
      const rows = await fetchAll('disease', (p, s) => client.listDiseases(letter, t, p, s), 1000);
      all.push(...rows.filter((r) => r.code.toUpperCase().startsWith(letter)));
    }
  const rows = uniqueBy(all, (r) => r.code);
  // KCD 3·4단 코드는 1만 개가 넘는다. 훨씬 적으면 업체가 앞부분 검색을 하지 않는 것이라 쓰지 않는다
  if (rows.length < 5000) throw new PublicDataError('disease_incomplete');
  return rows;
}

/** 자료 하나를 받아 바꾼다. 반환: 넣은 건수 */
async function fetchAndReplace(db: DbRunner, client: PublicDataClient, dataset: Dataset): Promise<number> {
  switch (dataset) {
    case 'hospital':
    case 'pharmacy': {
      const rows = uniqueBy(
        await fetchAll(dataset, (p, s) => client.listFacilities(dataset, p, s), 1000),
        (r) => r.id,
      ).filter((r) => r.id && r.name);
      await db.anon((tx) => replaceFacilities(tx, dataset, rows));
      return rows.length;
    }
    case 'hospital_dept': {
      const rows: { ykiho: string; dept: string }[] = [];
      for (const d of HIRA_DEPARTMENTS) {
        const hits = await fetchAll('hospital_dept', (p, s) => client.listFacilities('hospital', p, s, d.code), 1000);
        for (const h of hits) rows.push({ ykiho: h.id, dept: d.code });
      }
      const unique = uniqueBy(rows, (r) => `${r.dept}:${r.ykiho}`);
      await db.anon((tx) => replaceDepts(tx, unique));
      return unique.length;
    }
    case 'drug': {
      const rows = uniqueBy(await fetchAll('drug', (p, s) => client.listDrugs(p, s), 100), (r) => r.itemSeq);
      await db.anon((tx) => replaceDrugs(tx, rows));
      return rows.length;
    }
    case 'disease': {
      const rows = await fetchDiseases(client);
      await db.anon((tx) => replaceDiseases(tx, rows));
      return rows.length;
    }
  }
}

type Log = { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };

/**
 * 받을 때가 된 자료를 차례로 받는다(맡기에 성공한 것만). 실패는 원인 코드만 남기고 다음 자료로 넘어간다.
 * 반환: 자료별 결과(테스트·로그용)
 */
export async function syncDue(deps: {
  db: DbRunner;
  client: PublicDataClient;
  now: () => number;
  log: Log;
  maxAgeMs?: number;
}): Promise<Partial<Record<Dataset, number | string>>> {
  const out: Partial<Record<Dataset, number | string>> = {};
  for (const dataset of DATASETS) {
    const mine = await deps.db.anon((tx) => claim(tx, dataset, new Date(deps.now()), deps.maxAgeMs ?? SYNC_MAX_AGE_MS));
    if (!mine) continue;
    try {
      const count = await fetchAndReplace(deps.db, deps.client, dataset);
      await deps.db.anon((tx) => markDone(tx, dataset, new Date(deps.now()), count));
      deps.log.info({ publicDataSync: dataset, count }, 'public data synced');
      out[dataset] = count;
    } catch (e) {
      // 업체 원인 코드만(인증키·응답 본문은 싣지 않는다). 그 밖의 오류(DB 등)는 이름만
      const reason = e instanceof PublicDataError ? e.reason : `error_${(e as Error)?.name ?? 'unknown'}`;
      await deps.db.anon((tx) => markFailed(tx, dataset, reason.slice(0, 60))).catch(() => undefined);
      deps.log.warn({ publicDataSync: dataset, reason }, 'public data sync failed');
      out[dataset] = reason;
    }
  }
  return out;
}

/**
 * API 프로세스 안에서 주기적으로 syncDue 를 돈다(운영 서버에서 따로 작업을 돌릴 수 없어서). 시작 1분 뒤 처음, 그다음 6시간마다.
 * 한 번 도는 중이면 겹쳐 돌지 않는다. 반환: 멈추기
 */
export function startPublicDataSync(
  deps: Parameters<typeof syncDue>[0],
  opts: { firstMs?: number; everyMs?: number } = {},
) {
  let running = false;
  let stopped = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await syncDue(deps);
    } catch (e) {
      deps.log.warn({ err: (e as Error)?.name }, 'public data sync loop failed');
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => void tick(), opts.firstMs ?? 60_000);
  const every = setInterval(() => void tick(), opts.everyMs ?? 6 * 3600_000);
  first.unref?.();
  every.unref?.();
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(every);
  };
}
