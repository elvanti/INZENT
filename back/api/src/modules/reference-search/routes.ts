// 도구 검색(질병코드·약·병원·약국). 공공데이터포털을 서버에서 대신 부른다(웹 CSP 가 외부 주소를 막고, 인증키를 브라우저에 두지 않으려고).
// 검색어는 병명·약 이름·기관 이름·지역뿐이라(고객 정보 아님) 저장·감사하지 않는다.
// 내 주변 찾기의 좌표(설계사 브라우저 위치)도 업체로 넘기기만 하고 저장·로그하지 않는다. 인증키를 아끼려고 사용자당 분당 요청을 제한한다.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { requireAccess } from '../../plugins/auth.js';
import { requireTenant } from '../../plugins/tenant.js';
import { HttpError } from '../../http-error.js';
import { enforce, RateLimiter } from '../../rate-limit.js';
import { codesOf, HIRA_DEPARTMENTS, HIRA_HOSPITAL_KINDS, HIRA_SIDO } from '@inzent/shared';
import {
  PublicDataError,
  type FacilityQuery,
  type PublicDataClient,
  type SearchPage,
} from '../../adapters/public-data/data-go-kr.js';
import * as local from '../public-reference/index.js';

const Query = z.object({
  q: z.string().trim().min(1).max(50),
  page: z.coerce.number().int().min(1).max(100).default(1),
});
const Page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), total: z.number().int() });
const Disease = z.object({ code: z.string(), name: z.string(), aliases: z.string().optional() });
const Drug = z.object({
  itemSeq: z.string(),
  name: z.string(),
  company: z.string(),
  efficacy: z.string(),
  usage: z.string(),
  warning: z.string(),
  caution: z.string(),
  interaction: z.string(),
  sideEffect: z.string(),
  storage: z.string(),
  // 제품 목록 파일(0064)로 찾았을 때만: 전문의약품·일반의약품 등, 정·캡슐 등
  rxType: z.string().optional(),
  form: z.string().optional(),
});
const NEAR_RADII = [500, 1000, 3000, 5000];
const PharmacyQuery = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  sido: z.enum(codesOf(HIRA_SIDO)).optional(),
  emdong: z.string().trim().min(1).max(30).optional(),
  // 내 주변: 위도·경도는 둘 다 있어야 하고 대한민국 범위 안. 반경은 정해진 값만(넓은 반경은 결과가 많아 쓸모없다)
  lat: z.coerce.number().min(33).max(39).optional(),
  lng: z.coerce.number().min(124).max(132).optional(),
  radius: z.coerce
    .number()
    .int()
    .refine((r) => NEAR_RADII.includes(r), '반경은 500·1000·3000·5000m 중 하나입니다.')
    .optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
});
const HospitalQuery = PharmacyQuery.extend({
  kind: z.enum(codesOf(HIRA_HOSPITAL_KINDS)).optional(),
  dept: z.enum(codesOf(HIRA_DEPARTMENTS)).optional(),
});
const Facility = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  address: z.string(),
  phone: z.string(),
  homepage: z.string(),
  postNo: z.string(),
  openedOn: z.string(),
  doctors: z.number().int().nullable(),
  distance: z.number().int().nullable(),
  // 심평원 의료기관별 상세정보 파일(0062). 자료가 없는 기관은 null·빈 목록
  detail: z
    .object({
      hours: z
        .array(z.object({ open: z.string(), close: z.string() }).nullable())
        .length(7)
        .nullable(),
      lunch: z.string(),
      lunchSat: z.string(),
      reception: z.string(),
      receptionSat: z.string(),
      closedSun: z.string(),
      closedHoliday: z.string(),
      emergencyDay: z.boolean(),
      emergencyNight: z.boolean(),
      emergencyPhone: z.string(),
      parkingSpaces: z.number().int().nullable(),
      parkingFee: z.enum(['paid', 'free']).nullable(),
      parkingNote: z.string(),
      place: z.string(),
    })
    .nullable(),
  transit: z.array(
    z.object({
      mode: z.string(),
      route: z.string(),
      stop: z.string(),
      direction: z.string(),
      distance: z.string(),
      note: z.string(),
    }),
  ),
  specialties: z.array(z.string()),
  // 진료과목과 전문의 수(0064 진료과목 파일). 자료가 없으면 빈 목록
  subjects: z.array(z.object({ name: z.string(), specialists: z.number().int().nullable() })),
});
type RawQuery = Omit<FacilityQuery, 'near'> & { lat?: number; lng?: number; radius?: number };
/** 이름·시도·읍면동·내 위치 중 하나는 있어야 한다(조건 없이 전국 목록을 넘기면 쓸모없이 키만 쓴다) */
const narrowed = ({ lat, lng, radius, ...rest }: RawQuery): FacilityQuery => {
  if ((lat === undefined) !== (lng === undefined))
    throw new HttpError(400, 'bad_location', '위치는 위도와 경도를 같이 보내야 합니다.');
  const q: FacilityQuery =
    lat !== undefined && lng !== undefined ? { ...rest, near: { lat, lng, radius: radius ?? 1000 } } : rest;
  if (!q.name && !q.sido && !q.emdong && !q.near)
    throw new HttpError(
      400,
      'search_too_broad',
      '이름이나 지역(시도·읍면동) 중 하나를 넣거나 내 주변으로 찾아 주세요.',
    );
  return q;
};
const SEARCH_RULE = { max: 60, windowSec: 60 };

export function referenceSearchRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const client = (): PublicDataClient => {
    if (!deps.publicData)
      throw new HttpError(
        503,
        'search_unavailable',
        '검색 서비스가 아직 설정되지 않았습니다. 관리자에게 문의해 주세요.',
      );
    return deps.publicData;
  };
  // DB 에 받아 둔 자료(0061)가 있으면 그것으로 찾는다(빠르다). 받아 둔 자료 목록은 1분 동안 기억한다
  let synced = { at: -Infinity, set: new Set<local.Dataset | local.FileDataset>() };
  const has = async (...ds: (local.Dataset | local.FileDataset)[]) => {
    if (now() - synced.at > 60_000) synced = { at: now(), set: await deps.db.anon((tx) => local.syncedDatasets(tx)) };
    return ds.every((d) => synced.set.has(d));
  };
  // 업체 오류: 원인 코드(업체 결과 번호·HTTP 상태, 예 hospital_30·http_404)를 로그와 응답에 싣는다.
  // 5xx 는 errors.ts 가 internal_error 로 가리지만, 운영 서버 로그를 못 보는 사람이 화면에서 원인을 알 수 있게
  // 여기서는 직접 보낸다(2026-12-11). 원인 코드는 우리가 만든 짧은 이름뿐이라 인증키·검색어가 들어가지 않는다.
  const call = async <T>(
    req: { id: string; log: { warn: (o: object, m: string) => void } },
    // FastifyReply 는 경로마다 응답 스키마 제네릭이 달라 code·send 만 쓰려고 좁혀 받는다
    reply: unknown,
    run: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof PublicDataError)) throw e;
      const reason = /^[a-z0-9_]{1,40}$/i.test(e.reason) ? e.reason : 'unknown';
      req.log.warn({ publicData: reason }, 'public data search failed');
      (reply as { code: (n: number) => { send: (b: unknown) => unknown } }).code(502).send({
        error: {
          code: 'search_failed',
          message: '검색 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
          requestId: req.id,
          reason,
        },
      });
      return undefined as T; // 응답은 이미 보냈다
    }
  };

  /** 검색 결과(받아 둔 자료든 실시간이든)에 세부정보·교통·전문병원 분야를 붙인다. 업체 오류로 이미 응답했으면 그대로 */
  const withExtras = async <T extends { id: string }>(page: SearchPage<T> | undefined) => {
    if (!page) return page;
    const extras = await deps.db.anon((tx) =>
      local.facilityExtras(
        tx,
        page.items.map((f) => f.id),
      ),
    );
    return {
      ...page,
      items: page.items.map((f) => ({
        ...f,
        ...(extras.get(f.id) ?? { detail: null, transit: [], specialties: [], subjects: [] }),
      })),
    };
  };

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    app.get(
      '/tools/diseases',
      {
        preHandler: pre,
        schema: {
          operationId: 'searchDiseases',
          tags: ['tools'],
          querystring: Query,
          response: { 200: Page(Disease) },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        if (await has('disease')) return deps.db.anon((tx) => local.searchDiseases(tx, req.query.q, req.query.page));
        const c = client();
        return call(req, reply, () => c.searchDiseases(req.query.q, req.query.page));
      },
    );
    app.get(
      '/tools/drugs',
      {
        preHandler: pre,
        schema: {
          operationId: 'searchDrugs',
          tags: ['tools'],
          querystring: Query,
          response: { 200: Page(Drug) },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        // 제품 목록 파일(처방약 포함)이 있으면 그것으로 찾고 e약은요 설명을 붙인다
        if (await has('drug_product'))
          return deps.db.anon((tx) => local.searchDrugProducts(tx, req.query.q, req.query.page));
        if (await has('drug')) return deps.db.anon((tx) => local.searchDrugs(tx, req.query.q, req.query.page));
        const c = client();
        return call(req, reply, () => c.searchDrugs(req.query.q, req.query.page));
      },
    );
    app.get(
      '/tools/hospitals',
      {
        preHandler: pre,
        schema: {
          operationId: 'searchHospitals',
          tags: ['tools'],
          querystring: HospitalQuery,
          response: { 200: Page(Facility) },
        },
      },
      async (req, reply) => {
        const q = narrowed(req.query);
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        // 진료과목으로 좁히면 과목 자료도 받아 두었어야 한다
        if (await has('hospital', ...(q.dept ? (['hospital_dept'] as const) : [])))
          return withExtras(await deps.db.anon((tx) => local.searchFacilities(tx, 'hospital', q)));
        const c = client();
        return withExtras(await call(req, reply, () => c.searchHospitals(q)));
      },
    );
    app.get(
      '/tools/pharmacies',
      {
        preHandler: pre,
        schema: {
          operationId: 'searchPharmacies',
          tags: ['tools'],
          querystring: PharmacyQuery,
          response: { 200: Page(Facility) },
        },
      },
      async (req, reply) => {
        const q = narrowed(req.query);
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        if (await has('pharmacy'))
          return withExtras(await deps.db.anon((tx) => local.searchFacilities(tx, 'pharmacy', q)));
        const c = client();
        return withExtras(await call(req, reply, () => c.searchPharmacies(q)));
      },
    );
    // 검색 자료(0061)를 언제 받았는지·받다가 실패했는지(운영 로그를 못 보는 사람이 화면에서 확인)
    app.get(
      '/tools/reference-status',
      {
        preHandler: pre,
        schema: {
          operationId: 'getReferenceStatus',
          tags: ['tools'],
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  dataset: z.enum(['hospital', 'pharmacy', 'hospital_dept', 'drug', 'disease']),
                  status: z.enum(['idle', 'running', 'failed']),
                  syncedAt: z.string().nullable(),
                  rowCount: z.number().int(),
                  failReason: z.string().nullable(),
                }),
              ),
            }),
          },
        },
      },
      async () => ({ items: await deps.db.anon((tx) => local.syncStatus(tx)) }),
    );
  };
}
