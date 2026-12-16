// 미청구 보험금 조회 링크(spec 2026-12-08 unclaimed-codef §4, DB 0049). 서명 링크(signing/routes.ts)와 같은 모양이다.
// 설계사 쪽(/v1/customers/:id/unclaimed-*): 링크 발급·목록·회수, 결정 묶음(암호화 파일 참조 + version) 읽기·바꾸기.
//   토큰 원문은 응답의 링크 #fragment에만(서버·DB에는 sha256만). 발급·결정 쓰기는 고객 담당 설계사 본인만(RLS).
// 고객 쪽(/v1/public/unclaimed/*, 로그인 없음): 토큰은 본문으로, IP별 속도 제한.
//   열람 → 생년월일 확인(DB 안에서, 5회 실패 잠김) → CODEF 중계(링크별 호출 상한은 DB가 센다) → 설계사 기기 공개키 →
//   브라우저가 엔진 입력을 새 DEK로 암호화·래핑해 제출.
// CODEF 중계는 AGENTS.md §5 예외다: 요청·응답(주민번호·인증 정보 포함)을 DB·저장소·로그·오류·감사에 싣지 않고 그대로 넘긴다.
// 모든 응답은 Cache-Control: no-store.
import { randomUUID } from 'node:crypto';
import { readEnvelopeHeader } from '@inzent/crypto-core';
import { CUSTOMER_CONSENT_TYPES, ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url, hashToken, newToken, sha256 } from '@inzent/server-core';
import { CodefError, type CodefApi } from '../../adapters/codef/client.js';
import { audit } from '../../audit.js';
import { pgCause, rowsOf } from '../../db.js';
import { DataKeyBundle } from '../../keys.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter } from '../../rate-limit.js';

const LINK_TTL_HOURS = 72;
/** 엔진 입력(3년 치 진료·계약·지급) 평문 상한. 서명 이미지용 B64(20만 자)로는 모자라 따로 둔다 */
const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const CIPHER_B64_MAX = Math.ceil(((MAX_INPUT_BYTES + 1024) * 4) / 3);
const SUBMIT_BODY_LIMIT = CIPHER_B64_MAX + 64 * 1024;
const Token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const UNUSABLE = () =>
  new HttpError(400, 'link_unusable', '링크를 쓸 수 없습니다. 담당 설계사에게 새 링크를 요청해 주세요.');
const ORGANIZATION: Record<CodefApi, string> = {
  medical: '0020',
  insurance: '0001',
  register: '0001',
  car: '0003',
  carInfo: '0003',
  carFee: '0003',
};
/** 보험다모아 접속 주소(CODEF 세션정보 문서: 고정 값) */
const DAMOA_ADDRESS = 'https://e-insmarket.or.kr';
const isServerRejected = (e: unknown) => {
  const c = pgCause(e) as { code?: unknown; severity?: unknown };
  return typeof c.severity === 'string' && typeof c.code === 'string' && /^[0-9A-Z]{5}$/.test(c.code);
};

/** 서울 날짜 yyyyMMdd(오늘, 5년 전). 고지의무가 5년을 보고 미청구는 엔진이 기한(3년)으로 거른다(spec §10). 2월 29일의 5년 전은 2월 28일 */
function medicalRange(nowMs: number): { startDate: string; endDate: string } {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(nowMs);
  const [y, m, d] = p.split('-');
  const md = `${m}${d}` === '0229' ? '0228' : `${m}${d}`;
  return { startDate: `${Number(y) - 5}${md}`, endDate: `${y}${m}${d}` };
}

const LinkOut = z.object({
  id: z.uuid(),
  status: z.string(),
  expiresAt: z.string(),
  openedAt: z.string().nullable(),
  submittedAt: z.string().nullable(),
  inputFileId: z.uuid().nullable(),
});
const CodefOut = z.object({ code: z.string(), message: z.string(), extraMessage: z.string(), data: z.unknown() });

export function unclaimedRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    // 이 플러그인 경로만(캡슐화). 오류 응답에도 붙는다
    app.addHook('onSend', async (_req, reply) => {
      void reply.header('cache-control', 'no-store');
    });

    // ───────── 설계사 쪽 ─────────
    app.post(
      '/customers/:id/unclaimed-links',
      {
        preHandler: pre,
        schema: {
          operationId: 'issueUnclaimedLink',
          tags: ['unclaimed'],
          params: z.object({ id: z.uuid() }),
          response: { 201: z.object({ requestId: z.uuid(), link: z.string(), expiresAt: z.string() }) },
        },
      },
      async (req, reply) => {
        permit(req, 'signing_link.send', now());
        const tok = newToken();
        const me = req.auth!.sub;
        const out = await deps.db
          .tenant(ctxOf(req), async (tx) => {
            const c = rowsOf<{ birth: string | null; owner: string }>(
              await tx.execute(sql`select birth_date::text as birth, owner_user_id as owner from app.customer
                                   where id = ${req.params.id} and deleted_at is null`),
            )[0];
            if (!c) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
            // 제출물은 발급자 기기 키로 암호화되므로 담당 설계사 본인만 발급한다(최종 검사는 RLS)
            if (c.owner !== me) throw new HttpError(403, 'forbidden', '담당 설계사만 링크를 보낼 수 있습니다.');
            if (!c.birth)
              throw new HttpError(
                400,
                'customer_birth_date_required',
                '고객의 생년월일이 있어야 비대면 확인을 할 수 있습니다.',
              );
            // 고객이 조회를 마치고도 제출할 키가 없으면 헛걸음이라 발급 전에 막는다
            const keys = rowsOf(
              await tx.execute(sql`select 1 from app.key_generation g join app.device_key d
                                     on d.user_id = g.user_id and d.generation = g.generation and d.status = 'active'
                                   where g.user_id = ${me} and g.status = 'active' limit 1`),
            );
            if (!keys.length)
              throw new HttpError(409, 'planner_keys_missing', '기기 키를 먼저 등록해야 링크를 보낼 수 있습니다.');
            // 시간 지난·시도 한도에 닿은 열린 링크가 열린 링크 자리를 차지하지 않게 먼저 닫는다
            await tx.execute(sql`update app.unclaimed_request set status = 'expired'
                                where customer_id = ${req.params.id} and status in ('pending','opened') and expires_at <= now()`);
            await tx.execute(sql`update app.unclaimed_request set status = 'locked'
                                where customer_id = ${req.params.id} and status in ('pending','opened') and attempts >= max_attempts`);
            const row = rowsOf<{ id: string; expires_at: string }>(
              await tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
                values (${req.tenant!.tenantId}, ${req.params.id}, ${tok.hash}::bytea,
                  now() + make_interval(hours => ${LINK_TTL_HOURS}), ${me})
                returning id, expires_at::text`),
            )[0]!;
            await audit(tx, req, {
              action: 'unclaimed_create',
              tenantId: req.tenant!.tenantId,
              actorId: me,
              entityType: 'unclaimed_request',
              entityId: row.id,
            });
            return row;
          })
          .catch((e: unknown) => {
            if (pgCause(e).code === '23505')
              throw new HttpError(
                409,
                'link_open',
                '이 고객에게 아직 열린 링크가 있습니다. 회수한 뒤 새로 보내 주세요.',
              );
            if (pgCause(e).code === '42501') throw new HttpError(403, 'forbidden', '권한이 없습니다.');
            // 0055: 내 쿠폰 - 열린 내 링크 < 1
            if (pgCause(e).code === 'IZC01')
              throw new HttpError(
                409,
                'coupon_insufficient',
                // 쿠폰 구매는 결제가 열린 곳(지금은 개발·스테이징)에서만 안내한다
                deps.couponTestCharge === true
                  ? '쿠폰이 없습니다. 쿠폰을 사거나 조직 대표·관리자에게 받은 뒤 보내 주세요.'
                  : '쿠폰이 없습니다. 조직 대표·관리자에게 쿠폰을 받은 뒤 보내 주세요.',
              );
            throw e;
          });
        return reply.status(201).send({
          requestId: out.id,
          link: `${deps.webBaseUrl}/unclaimed#t=${tok.raw}`,
          expiresAt: new Date(out.expires_at).toISOString(),
        });
      },
    );

    app.get(
      '/customers/:id/unclaimed-links',
      {
        preHandler: pre,
        schema: {
          operationId: 'listUnclaimedLinks',
          tags: ['unclaimed'],
          params: z.object({ id: z.uuid() }),
          response: { 200: z.object({ items: z.array(LinkOut) }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const items = await deps.db.tenant(ctxOf(req), async (tx) =>
          rowsOf<z.infer<typeof LinkOut>>(
            await tx.execute(sql`select id, case when status in ('pending','opened') and expires_at <= now() then 'expired' else status::text end as status, expires_at::text as "expiresAt", opened_at::text as "openedAt",
                                        submitted_at::text as "submittedAt", input_file_id as "inputFileId"
                                   from app.unclaimed_request where customer_id = ${req.params.id} order by created_at desc`),
          ),
        );
        const iso = (s: string | null) => (s ? new Date(s).toISOString() : null);
        return {
          items: items.map((i) => ({
            ...i,
            expiresAt: iso(i.expiresAt)!,
            openedAt: iso(i.openedAt),
            submittedAt: iso(i.submittedAt),
          })),
        };
      },
    );

    app.post(
      '/unclaimed-links/:id/revoke',
      {
        preHandler: pre,
        schema: {
          operationId: 'revokeUnclaimedLink',
          tags: ['unclaimed'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'signing_link.revoke', now());
        const n = await deps.db.tenant(ctxOf(req), async (tx) => {
          const r = rowsOf<{ id: string }>(
            await tx.execute(
              sql`update app.unclaimed_request set status = 'revoked' where id = ${req.params.id} and status in ('pending','opened') returning id`,
            ),
          );
          if (r[0])
            await audit(tx, req, {
              action: 'unclaimed_revoke',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'unclaimed_request',
              entityId: r[0].id,
            });
          return r.length;
        });
        if (n !== 1) throw new HttpError(404, 'not_found', '회수할 수 있는 링크가 없습니다.');
        return reply.status(204).send(null);
      },
    );

    app.get(
      '/customers/:id/unclaimed-decisions',
      {
        preHandler: pre,
        schema: {
          operationId: 'getUnclaimedDecisions',
          tags: ['unclaimed'],
          params: z.object({ id: z.uuid() }),
          response: { 200: z.object({ fileId: z.uuid().nullable(), version: z.number().int() }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        return deps.db.tenant(ctxOf(req), async (tx) => {
          const c = rowsOf(
            await tx.execute(sql`select 1 from app.customer where id = ${req.params.id} and deleted_at is null`),
          );
          if (!c.length) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
          const r = rowsOf<{ fileId: string; version: number }>(
            await tx.execute(sql`select file_id as "fileId", version from app.unclaimed_decision_set
                                 where customer_id = ${req.params.id}`),
          )[0];
          return r ?? { fileId: null, version: 0 };
        });
      },
    );

    app.put(
      '/customers/:id/unclaimed-decisions',
      {
        preHandler: pre,
        schema: {
          operationId: 'putUnclaimedDecisions',
          tags: ['unclaimed'],
          params: z.object({ id: z.uuid() }),
          // version 0 = 아직 묶음이 없음(처음 저장)
          body: z.object({ fileId: z.uuid(), version: z.number().int().min(0) }),
          response: { 200: z.object({ version: z.number().int() }) },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const me = req.auth!.sub;
        const { fileId, version } = req.body;
        const conflict = () => new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
        return deps.db
          .tenant(ctxOf(req), async (tx) => {
            const c = rowsOf<{ owner: string }>(
              await tx.execute(sql`select owner_user_id as owner from app.customer
                                   where id = ${req.params.id} and deleted_at is null`),
            )[0];
            if (!c) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
            if (c.owner !== me) throw new HttpError(403, 'forbidden', '담당 설계사만 결정을 저장할 수 있습니다.');
            const f = rowsOf<{ key: string | null }>(
              await tx.execute(sql`select storage_key as key from app.file_object where id = ${fileId} and deleted_at is null
                                   and owner_user_id = ${me} and purpose::text = 'unclaimed_decisions'`),
            );
            if (!f.length) throw new HttpError(400, 'bad_file', '결정 묶음 파일이 아니거나 본인 파일이 아닙니다.');
            // 등록만 하고 본문을 올리지 않은 파일로 참조를 바꾸면 이후 결정을 못 연다 → 기존 참조를 지킨다
            const key = f[0]!.key;
            if (!key || !(await deps.objectStore.exists(key)))
              throw new HttpError(409, 'documents_not_uploaded', '아직 올리지 않은 파일입니다.');
            if (version === 0) {
              const r = rowsOf<{ version: number }>(
                await tx.execute(sql`insert into app.unclaimed_decision_set (tenant_id, customer_id, file_id, updated_by)
                  values (${req.tenant!.tenantId}, ${req.params.id}, ${fileId}, ${me}) on conflict (customer_id) do nothing
                  returning version`),
              )[0];
              if (!r) throw conflict();
              return { version: r.version };
            }
            const r = rowsOf<{ version: number }>(
              await tx.execute(sql`update app.unclaimed_decision_set set file_id = ${fileId}, updated_by = ${me}
                                   where customer_id = ${req.params.id} and version = ${version} returning version`),
            )[0];
            if (!r) throw conflict();
            return { version: r.version };
          })
          .catch((e: unknown) => {
            if (pgCause(e).code === '42501') throw new HttpError(403, 'forbidden', '권한이 없습니다.');
            throw e;
          });
      },
    );

    // ───────── 고객 쪽(로그인 없음) ─────────
    const publicLimit = (req: FastifyRequest, reply: Parameters<typeof enforce>[1]) =>
      enforce(limiter, reply, [{ key: `unclaimed:ip:${ipOf(req)}`, rule: { max: 120, windowSec: 15 * 60 } }]);
    // 거부된 호출의 트랜잭션은 되돌려져 unclaimed_lock 이 쓴 만료 표시도 사라진다 — 따로 커밋하는 정리 호출로 만료만 남긴다
    const settle = (token: string) =>
      deps.db
        .anon((tx) => tx.execute(sql`select app.unclaimed_settle(${hashToken(token)}::bytea)`))
        .catch(() => app.log.warn({ unclaimedSettle: 'failed' }, 'unclaimed link settle failed'));
    // 동의서 5종이 유효하지 않은 링크(0052): 링크는 쓸 수 있으니 닫지 않고 동의로 돌려보낸다
    const CONSENT_REQUIRED = () =>
      new HttpError(409, 'consent_required', '개인정보 처리 동의가 필요합니다. 동의한 뒤 다시 시도해 주세요.');
    const rejected = async (e: unknown, token?: string): Promise<never> => {
      const c = pgCause(e);
      if (c.code === 'P0001') {
        if (c.message?.includes('consent required')) throw CONSENT_REQUIRED();
        if (token) await settle(token);
        throw UNUSABLE();
      }
      throw e;
    };
    const callDb = <T>(fn: Parameters<typeof deps.db.anon<T>>[0], token?: string) =>
      deps.db.anon(fn).catch((e: unknown) => rejected(e, token));

    app.post(
      '/public/unclaimed/open',
      {
        schema: {
          operationId: 'publicUnclaimedOpen',
          tags: ['public-unclaimed'],
          body: z.object({ token: Token }),
          response: {
            200: z.object({
              status: z.string(),
              customerName: z.string(),
              expiresAt: z.string(),
              remainingAttempts: z.number().int(),
              verified: z.boolean(),
              /** 비밀번호 등을 감쌀 CODEF RSA 공개키. CODEF 설정이 없으면 null */
              codefPublicKey: z.string().nullable(),
            }),
          },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        const r = await callDb(
          async (tx) =>
            rowsOf<{
              status: string;
              customer_name_masked: string;
              expires_at: string;
              remaining_attempts: number;
              verified: boolean;
            }>(await tx.execute(sql`select * from app.unclaimed_open(${hashToken(req.body.token)}::bytea)`))[0]!,
        );
        return {
          status: r.status,
          customerName: r.customer_name_masked,
          expiresAt: new Date(r.expires_at).toISOString(),
          remainingAttempts: r.remaining_attempts,
          verified: r.verified,
          codefPublicKey: deps.codef?.publicKey ?? null,
        };
      },
    );

    app.post(
      '/public/unclaimed/verify',
      {
        schema: {
          operationId: 'publicUnclaimedVerify',
          tags: ['public-unclaimed'],
          body: z.object({ token: Token, birthDate: z.iso.date() }),
          response: { 200: z.object({ ok: z.boolean(), status: z.string(), remainingAttempts: z.number().int() }) },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        const r = await callDb(
          async (tx) =>
            rowsOf<{ ok: boolean; status: string; remaining_attempts: number }>(
              await tx.execute(
                sql`select * from app.unclaimed_verify(${hashToken(req.body.token)}::bytea, ${req.body.birthDate}::date)`,
              ),
            )[0]!,
        );
        return { ok: r.ok, status: r.status, remainingAttempts: r.remaining_attempts };
      },
    );

    // CODEF 중계(0060, 사용자 결정 B): 접수만 하고 바로 돌아가고(Cloudflare 응답 100초 제한) 결과는 브라우저가 relay-result 로 받아 간다.
    // 브라우저가 만든 요청 번호가 같으면 CODEF 를 다시 부르지 않는다(멱등). DB 에는 상태만, 결과는 이 프로세스 메모리에서 한 번만 넘긴다
    // (디스크·로그·DB 에 싣지 않는다. 받아 가면 바로, 안 받아 가도 RESULT_TTL_MS 뒤 지운다). 서버가 재시작되면 결과는 사라지고 다시 조회해야 한다.
    // 여러 API 인스턴스로 늘리면 결과 조회가 같은 인스턴스로 가야 한다(sticky) — 지금은 단일 인스턴스.
    const RESULT_TTL_MS = 5 * 60_000;
    const MAX_RESULTS = 500;
    type Held = { at: number } & ({ ok: true; out: z.infer<typeof CodefOut> } | { ok: false; reason: string });
    const results = new Map<string, Held>();
    // 같은 번호를 대소문자만 달리 보내도 같은 결과를 찾게 한다(DB uuid 는 대소문자를 가리지 않는다)
    const keyOf = (id: string) => id.toLowerCase();
    // 결과마다 따로 기한 타이머를 둔다: 주기적으로 훑으면 훑는 간격만큼 기한을 넘겨 남는다
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const drop = (k: string) => {
      results.delete(k);
      clearTimeout(timers.get(k));
      timers.delete(k);
    };
    const hold = (id: string, h: Held) => {
      const k = keyOf(id);
      drop(k);
      while (results.size >= MAX_RESULTS) drop(results.keys().next().value!);
      results.set(k, h);
      const timer = setTimeout(() => drop(k), RESULT_TTL_MS);
      timer.unref();
      timers.set(k, timer);
    };
    app.addHook('onClose', async () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      results.clear();
    });
    const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
    const pollLimit = (req: FastifyRequest, reply: Parameters<typeof enforce>[1]) =>
      // 조회 하나에 최대 300초 동안 몇 초마다 묻는다. 접수(publicLimit)와 예산을 따로 둔다
      enforce(limiter, reply, [{ key: `unclaimed:poll:ip:${ipOf(req)}`, rule: { max: 900, windowSec: 15 * 60 } }]);
    const CODEF_FAILED = (reason?: string) =>
      new HttpError(502, 'codef_failed', `조회 업체 응답을 받지 못했습니다${reason ? `(${reason})` : ''}.`);
    const RelayStatus = z.enum(['running', 'done', 'failed']);

    const relay = (api: CodefApi, twoWay: boolean) =>
      app.post(
        `/public/unclaimed/${api}${twoWay ? '/2way' : ''}`,
        {
          schema: {
            operationId: `publicUnclaimed${api[0]!.toUpperCase()}${api.slice(1)}${twoWay ? 'TwoWay' : ''}`,
            tags: ['public-unclaimed'],
            body: z.object({ token: Token, requestId: z.uuid(), input: z.record(z.string(), z.unknown()) }),
            response: { 202: z.object({ requestId: z.uuid(), status: RelayStatus }) },
          },
        },
        async (req, reply) => {
          publicLimit(req, reply);
          const codef = deps.codef;
          if (!codef) throw new HttpError(503, 'codef_unconfigured', '지금은 조회를 할 수 없습니다.');
          const { token, requestId } = req.body;
          const r = await callDb(
            async (tx) =>
              rowsOf<{ status: z.infer<typeof RelayStatus>; started: boolean }>(
                await tx.execute(
                  sql`select * from app.unclaimed_relay_start(${hashToken(token)}::bytea, ${requestId}::uuid, ${api}, ${twoWay})`,
                ),
              )[0]!,
            token,
          );
          if (r.started) {
            // 조회 기간은 서버가 정한다. 2way 도 1차 파라미터를 다시 보내야 해서 같이 덮어쓴다(고객 값은 무시)
            // 심평원은 민감상병 포함(type 1, 기본은 미포함): 미청구·고지의무에 정신과 등 민감 진료도 봐야 한다(2026-12-09 사용자 결정, 민감정보 동의 범위)
            const body: Record<string, unknown> = {
              ...req.body.input,
              organization: ORGANIZATION[api],
              ...(api === 'medical' && { ...medicalRange(now()), type: '1' }),
            };
            const log = req.log;
            // 보험다모아 소유자동차 1차 요청은 세션정보를 먼저 받아 detailParam 으로 붙인다(CODEF 문서: 필수 선행, 본인인증·과금 없음).
            // 뒤 조회(자동차보험정보·보험료계산)는 소유자동차 응답의 세션 키를 브라우저가 실어 보낸다
            const send = async () => {
              if (api !== 'car' || twoWay || body.detailParam) return codef.call(api, body);
              const s = await codef.call('damoaSession', { organization: '0003', address: DAMOA_ADDRESS });
              const p = (s.data as { commDetailParam?: unknown } | null)?.commDetailParam;
              // 세션을 못 받으면 그 응답(오류 코드)을 그대로 넘긴다
              if (s.code !== 'CF-00000' || typeof p !== 'string' || !p) return s;
              return codef.call(api, { ...body, detailParam: p });
            };
            void send()
              .then(
                (out) => {
                  hold(requestId, { at: now(), ok: true, out });
                  return true;
                },
                (e: unknown) => {
                  hold(requestId, { at: now(), ok: false, reason: e instanceof CodefError ? e.reason : 'internal' });
                  // 입력·응답은 싣지 않는다(오류 종류만)
                  if (!(e instanceof CodefError))
                    log.error({ unclaimedRelay: 'unexpected_error' }, 'codef relay failed');
                  return false;
                },
              )
              .then(async (ok) => {
                // 성공 여부는 업체 응답으로 정한다(메모리 결과가 그새 밀려나도 바뀌지 않는다). 끝 적기는 멱등이라
                // 잠깐의 DB 오류는 결과 기한 안에서 몇 번 다시 적는다(CODEF 는 다시 부르지 않는다)
                for (let i = 0; i < 4; i += 1) {
                  try {
                    await deps.db.anon((tx) =>
                      tx.execute(
                        sql`select app.unclaimed_relay_finish(${hashToken(token)}::bytea, ${requestId}::uuid, ${ok})`,
                      ),
                    );
                    return;
                  } catch {
                    if (i < 3) await sleep(1000 * 2 ** i);
                  }
                }
                log.warn({ unclaimedRelay: 'finish_failed' }, 'unclaimed relay finish failed');
              });
          }
          return reply.status(202).send({ requestId, status: r.status });
        },
      );
    for (const api of ['medical', 'insurance', 'register', 'car', 'carInfo', 'carFee'] as const) {
      relay(api, false);
      relay(api, true);
    }

    app.post(
      '/public/unclaimed/relay-result',
      {
        schema: {
          operationId: 'publicUnclaimedRelayResult',
          tags: ['public-unclaimed'],
          body: z.object({ token: Token, requestId: z.uuid() }),
          response: {
            200: z.discriminatedUnion('status', [
              z.object({ status: z.literal('running') }),
              z.object({ status: z.literal('done'), result: CodefOut }),
            ]),
          },
        },
      },
      async (req, reply) => {
        pollLimit(req, reply);
        const { token, requestId } = req.body;
        const status = await callDb(
          async (tx) =>
            rowsOf<{ s: z.infer<typeof RelayStatus> | null }>(
              await tx.execute(
                sql`select app.unclaimed_relay_status(${hashToken(token)}::bytea, ${requestId}::uuid) s`,
              ),
            )[0]!.s,
        );
        if (!status) throw new HttpError(404, 'relay_not_found', '조회 요청을 찾을 수 없습니다. 다시 조회해 주세요.');
        if (status === 'running') return { status };
        const held = results.get(keyOf(requestId));
        drop(keyOf(requestId));
        if (status === 'failed') throw CODEF_FAILED(held && !held.ok ? held.reason : undefined);
        if (!held || !held.ok || now() - held.at > RESULT_TTL_MS)
          throw new HttpError(410, 'relay_result_gone', '조회 결과가 만료됐습니다. 다시 조회해 주세요.');
        return { status, result: held.out };
      },
    );

    app.post(
      '/public/unclaimed/keys',
      {
        schema: {
          operationId: 'publicUnclaimedKeys',
          tags: ['public-unclaimed'],
          body: z.object({ token: Token }),
          response: {
            200: z.object({
              tenantId: z.uuid(),
              generation: z.number().int(),
              keys: z.array(z.object({ deviceKeyId: z.uuid(), alg: z.string(), publicKey: z.string() })),
            }),
          },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        const rows = await callDb(
          async (tx) =>
            rowsOf<{
              tenant_id: string;
              generation: number;
              device_key_id: string;
              alg: string;
              public_key: Uint8Array;
            }>(await tx.execute(sql`select * from app.unclaimed_recipient_keys(${hashToken(req.body.token)}::bytea)`)),
          req.body.token,
        );
        if (!rows.length)
          throw new HttpError(409, 'planner_keys_missing', '담당 설계사의 기기 키가 없어 지금은 제출할 수 없습니다.');
        return {
          tenantId: rows[0]!.tenant_id,
          generation: rows[0]!.generation,
          keys: rows.map((k) => ({ deviceKeyId: k.device_key_id, alg: k.alg, publicKey: b64url(k.public_key) })),
        };
      },
    );

    // 동의서 5종(0051): 확인 통과한 링크만. 이미 유효한 동의가 있는 고객이면 consented(다시 묻지 않는다)
    app.post(
      '/public/unclaimed/consent-documents',
      {
        schema: {
          operationId: 'publicUnclaimedConsentDocuments',
          tags: ['public-unclaimed'],
          body: z.object({ token: Token }),
          response: {
            200: z.object({
              consented: z.boolean(),
              documents: z.array(
                z.object({
                  id: z.uuid(),
                  consentType: z.enum(CUSTOMER_CONSENT_TYPES),
                  version: z.string(),
                  body: z.string(),
                }),
              ),
            }),
          },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        const rows = await callDb(
          async (tx) =>
            rowsOf<{
              id: string;
              consent_type: (typeof CUSTOMER_CONSENT_TYPES)[number];
              version: string;
              body_text: string | null;
              granted: boolean;
            }>(
              await tx.execute(sql`select * from app.unclaimed_consent_documents(${hashToken(req.body.token)}::bytea)`),
            ),
          req.body.token,
        );
        if (rows.length !== CUSTOMER_CONSENT_TYPES.length)
          throw new HttpError(503, 'consent_documents_missing', '지금은 동의서를 불러올 수 없습니다.');
        return {
          consented: rows.every((r) => r.granted),
          documents: rows.map((r) => ({
            id: r.id,
            consentType: r.consent_type,
            version: r.version,
            body: r.body_text ?? '',
          })),
        };
      },
    );

    app.post(
      '/public/unclaimed/consent',
      {
        schema: {
          operationId: 'publicUnclaimedConsent',
          tags: ['public-unclaimed'],
          body: z.object({
            token: Token,
            documentIds: z.array(z.uuid()).length(CUSTOMER_CONSENT_TYPES.length),
          }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        try {
          await deps.db.anon((tx) =>
            tx.execute(
              sql`select app.unclaimed_consent(${hashToken(req.body.token)}::bytea, ${`{${req.body.documentIds.join(',')}}`}::uuid[])`,
            ),
          );
        } catch (e) {
          const c = pgCause(e);
          if (c.code === 'P0001' && c.message?.includes('consent documents changed'))
            throw new HttpError(409, 'consent_changed', '동의서가 바뀌었습니다. 새로 고친 뒤 다시 동의해 주세요.');
          if (c.code === 'P0001' && c.message?.includes('consent documents missing'))
            throw new HttpError(503, 'consent_documents_missing', '지금은 동의서를 불러올 수 없습니다.');
          if (c.code === 'P0001') {
            await settle(req.body.token);
            throw UNUSABLE();
          }
          throw e;
        }
        return reply.code(204).send(null);
      },
    );

    app.post(
      '/public/unclaimed/submit',
      {
        bodyLimit: SUBMIT_BODY_LIMIT,
        schema: {
          operationId: 'publicUnclaimedSubmit',
          tags: ['public-unclaimed'],
          body: z.object({
            token: Token,
            dataKey: DataKeyBundle,
            file: z.object({
              cipher: z
                .string()
                .regex(/^[A-Za-z0-9_-]+$/)
                .max(CIPHER_B64_MAX),
              sizeBytes: z.number().int().min(1).max(MAX_INPUT_BYTES),
              sha256Cipher: z.string().regex(/^[0-9a-f]{64}$/),
            }),
          }),
          response: { 200: z.object({ status: z.literal('submitted') }) },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        const b = req.body;
        const env = fromB64url(b.file.cipher);
        let h: ReturnType<typeof readEnvelopeHeader>;
        try {
          h = readEnvelopeHeader(env);
        } catch {
          throw new HttpError(400, 'bad_envelope', '조회 결과 암호문 형식이 올바르지 않습니다.');
        }
        if (h.fieldTypeId !== ENC_FIELD_TYPE_IDS.file || h.dekId !== b.dataKey.id.toLowerCase())
          throw new HttpError(400, 'bad_envelope', '조회 결과 암호문의 종류나 키가 맞지 않습니다.');
        const digest = sha256(env);
        if (digest.toString('hex') !== b.file.sha256Cipher)
          throw new HttpError(400, 'content_mismatch', '보낸 해시와 암호문이 다릅니다.');
        // 저장소에 쓰기 전에 링크가 확인된 열린 링크인지 본다(아니면 put 없이 거부). 그 사이 바뀌면 unclaimed_submit 이 다시 거부한다
        await callDb(async (tx) => {
          await tx.execute(sql`select 1 from app.unclaimed_recipient_keys(${hashToken(b.token)}::bytea)`);
        }, b.token);
        // 저장소 먼저(무작위 키, 암호문) → DB 가 커밋하지 않은 것이 확실할 때만 지운다(signing submit 과 같은 규칙)
        const key = `u/${randomUUID()}`;
        await deps.objectStore.put(key, env);
        try {
          await deps.db.anon((tx) =>
            tx.execute(sql`select app.unclaimed_submit(${hashToken(b.token)}::bytea, ${b.dataKey.id}::uuid, ${b.dataKey.generation},
              ${JSON.stringify(b.dataKey.wraps.map((w) => ({ device_key_id: w.deviceKeyId, alg: w.alg, enc: fromB64url(w.enc).toString('hex'), wrapped_dek: fromB64url(w.wrappedDek).toString('hex') })))}::jsonb,
              ${JSON.stringify({ storage_key: key, mime: 'application/json', size_bytes: b.file.sizeBytes, cipher_bytes: env.length, sha256_cipher: digest.toString('hex') })}::jsonb)`),
          );
        } catch (e) {
          // 서버가 거부했으면(SQLSTATE 있는 오류 응답) 커밋되지 않았다 → 지운다. 연결 끊김이면 커밋됐을 수 있어 남긴다(암호문뿐)
          if (isServerRejected(e))
            await deps.objectStore
              .delete(key)
              .catch(() => req.log.warn({ orphanCleanup: 'failed' }, 'unclaimed input orphan delete failed'));
          else
            req.log.warn({ orphanCleanup: 'skipped_unknown_outcome' }, 'unclaimed submit outcome unknown; object kept');
          // 키를 받은 뒤 설계사 기기가 바뀌었다(해제·추가·세대 교체). 링크는 그대로 쓸 수 있으니 닫지 않고 키를 다시 받게 한다
          const c = pgCause(e);
          if (c.code === 'P0001' && /wrap target|is not wrapped for/.test(c.message ?? ''))
            throw new HttpError(409, 'recipients_changed', '담당 설계사의 기기가 바뀌었습니다. 다시 보내 주세요.');
          return rejected(e, b.token);
        }
        return { status: 'submitted' as const };
      },
    );
  };
}
