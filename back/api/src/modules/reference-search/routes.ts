// 도구 검색(질병코드·약·병원·약국). 공공데이터포털을 서버에서 대신 부른다(웹 CSP 가 외부 주소를 막고, 인증키를 브라우저에 두지 않으려고).
// 검색어는 병명·약 이름·기관 이름·지역뿐이라(고객 정보 아님) 저장·감사하지 않는다. 인증키를 아끼려고 사용자당 분당 요청을 제한한다.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { requireAccess } from '../../plugins/auth.js';
import { requireTenant } from '../../plugins/tenant.js';
import { HttpError } from '../../http-error.js';
import { enforce, RateLimiter } from '../../rate-limit.js';
import { codesOf, HIRA_DEPARTMENTS, HIRA_HOSPITAL_KINDS, HIRA_SIDO } from '@inzent/shared';
import { PublicDataError, type FacilityQuery, type PublicDataClient } from '../../adapters/public-data/data-go-kr.js';

const Query = z.object({
  q: z.string().trim().min(1).max(50),
  page: z.coerce.number().int().min(1).max(100).default(1),
});
const Page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), total: z.number().int() });
const Disease = z.object({ code: z.string(), name: z.string() });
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
});
const PharmacyQuery = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  sido: z.enum(codesOf(HIRA_SIDO)).optional(),
  emdong: z.string().trim().min(1).max(30).optional(),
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
});
/** 이름·시도·읍면동 중 하나는 있어야 한다(조건 없이 전국 목록을 넘기면 쓸모없이 키만 쓴다) */
const narrowed = (q: FacilityQuery) => {
  if (!q.name && !q.sido && !q.emdong)
    throw new HttpError(400, 'search_too_broad', '이름이나 지역(시도·읍면동) 중 하나는 넣어 주세요.');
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
  // 업체 오류는 원인 코드만 로그에 남긴다. 5xx 응답은 errors.ts 가 internal_error 로 가리므로 웹은 상태(502·503)로 구분한다
  const call = async <T>(req: { log: { warn: (o: object, m: string) => void } }, run: () => Promise<T>) => {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof PublicDataError)) throw e;
      req.log.warn({ publicData: e.reason }, 'public data search failed');
      throw new HttpError(502, 'search_failed', '검색 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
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
        const c = client();
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        return call(req, () => c.searchDiseases(req.query.q, req.query.page));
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
        const c = client();
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        return call(req, () => c.searchDrugs(req.query.q, req.query.page));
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
        const c = client();
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        return call(req, () => c.searchHospitals(q));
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
        const c = client();
        enforce(limiter, reply, [{ key: `search:${req.auth!.sub}`, rule: SEARCH_RULE }]);
        return call(req, () => c.searchPharmacies(q));
      },
    );
  };
}
