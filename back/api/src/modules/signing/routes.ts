// 비대면 서명 링크(F16, TASK-075, D-031).
// 설계사 쪽(/v1/claims/:id/signing-links): 링크 발급·목록·회수. 발급하면 청구 draft → awaiting_signature. 토큰 원문은 응답의 링크 #fragment에만
//   (서버·DB에는 sha256만). 문자 발송은 벤더 결정(N35) 전이라 설계사가 링크를 직접 전달한다.
// 고객 쪽(/v1/public/sign/*, 로그인 없음): 토큰은 본문으로(쿼리·경로에 두지 않아 로그에 안 남음), IP별 속도 제한.
//   열람 → 생년월일 확인(DB 안에서 비교, 5회 실패 영구 잠김) → 설계사 기기 공개키 → 브라우저가 서명 이미지를 새 DEK로 암호화·래핑해 제출.
//   서버는 봉투 헤더만 검사하고 저장, 규칙은 DB(0015)가 강제한다.
import { randomUUID } from 'node:crypto';
import { readEnvelopeHeader } from '@inzent/crypto-core';
import { ENC_FIELD_TYPE_IDS, PARTY_ROLES } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url, hashToken, newToken, sha256 } from '@inzent/server-core';
import { audit } from '../../audit.js';
import { rowsOf } from '../../db.js';
import { B64, DataKeyBundle } from '../../keys.js';
import { requireAccess } from '../../plugins/auth.js';
import { claimSigners } from '../claim-parties/index.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter } from '../../rate-limit.js';

const LINK_TTL_HOURS = 72;
const MAX_SIGNATURES = 5;
/** 서명 이미지 암호문은 B64 상한(20만 자 ≈ 150KB)에 묶인다. 평문 크기 상한도 그 안으로 맞춘다 */
const B64_MAX_CHARS = 200_000;
const MAX_SIGNATURE_BYTES = 150_000;
/** 서명 이미지 base64 전부 + 래핑본·이름 등 여유 256KB. 전역 1MB 로는 스키마가 허용하는 최대 본문이 413 이 된다 */
const SUBMIT_BODY_LIMIT = MAX_SIGNATURES * B64_MAX_CHARS + 256 * 1024;
const Token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const UNUSABLE = () =>
  new HttpError(400, 'link_unusable', '링크를 쓸 수 없습니다. 담당 설계사에게 새 링크를 요청해 주세요.');

const LinkOut = z.object({
  id: z.uuid(),
  roles: z.array(z.string()),
  status: z.string(),
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  expiresAt: z.string(),
  openedAt: z.string().nullable(),
  submittedAt: z.string().nullable(),
});

export function signingRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    // ───────── 설계사 쪽 ─────────
    app.post(
      '/claims/:id/signing-links',
      {
        preHandler: pre,
        schema: {
          operationId: 'issueSigningLink',
          tags: ['signing'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            roles: z.array(z.enum(PARTY_ROLES)).min(1).max(5),
            recipientPhoneLast4: z
              .string()
              .regex(/^\d{4}$/)
              .optional(),
          }),
          response: { 201: z.object({ requestId: z.uuid(), link: z.string(), expiresAt: z.string() }) },
        },
      },
      async (req, reply) => {
        permit(req, 'signing_link.send', now());
        const tok = newToken();
        const out = await deps.db
          .tenant(ctxOf(req), async (tx) => {
            const c = rowsOf<{ status: string; birth: string | null }>(
              await tx.execute(sql`select c.status::text as status, cu.birth_date::text as birth from app.claim c
                                   left join app.customer cu on cu.id = c.insured_customer_id where c.id = ${req.params.id} and c.deleted_at is null for no key update of c`),
            )[0];
            if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
            if (!['draft', 'awaiting_signature'].includes(c.status))
              throw new HttpError(409, 'claim_locked', '서명을 받을 수 있는 상태가 아닙니다.');
            const { roles, mode } = await claimSigners(tx, req.params.id, new Date(now()).toISOString());
            if (!roles.length) throw new HttpError(409, 'signature_not_required', '이 양식은 서명이 필요 없습니다.');
            if (
              mode !== 'untact' ||
              roles.length !== 1 ||
              roles[0] !== 'insured' ||
              req.body.roles.length !== 1 ||
              req.body.roles[0] !== 'insured'
            )
              throw new HttpError(
                409,
                'in_person_required',
                '피보험자 외의 필수 서명은 대면으로 받아 주세요. 같은 사람인 경우 청구 당사자에서 동일로 지정해 주세요.',
              );
            if (!c.birth)
              throw new HttpError(
                400,
                'insured_birth_date_required',
                '피보험 고객의 생년월일이 있어야 비대면 확인을 할 수 있습니다.',
              );
            // 링크 확인은 청구의 피보험 고객 생년월일로 한다. 피보험자 당사자 행이 다른 고객이면 그 사람의 내용에 남이 서명하게 된다
            const stale = rowsOf<{ n: number }>(
              await tx.execute(sql`select count(*)::int as n from app.claim_party p join app.claim c on c.id = p.claim_id
                where p.claim_id = ${req.params.id} and p.role = 'insured' and p.customer_id is not null
                  and p.customer_id is distinct from c.insured_customer_id`),
            )[0]!.n;
            if (stale)
              throw new HttpError(
                409,
                'insured_party_mismatch',
                '청구 당사자의 피보험자가 청구의 피보험 고객과 다릅니다. 청구 당사자를 다시 저장해 주세요.',
              );
            // D-031 규칙 1: 새 링크 전에 같은 청구의 시간 지난 열린 링크는 expired, 시도 한도에 닿은 열린 링크는 locked로 남긴다
            await tx.execute(sql`update app.signature_request set status = 'expired'
                                where claim_id = ${req.params.id} and status in ('pending','opened') and expires_at <= now()`);
            await tx.execute(sql`update app.signature_request set status = 'locked'
                                where claim_id = ${req.params.id} and status in ('pending','opened') and attempts >= max_attempts`);
            const r = rowsOf<{ id: string; expires_at: string }>(
              await tx.execute(sql`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, recipient_phone_last4, expires_at, created_by)
              values (${req.tenant!.tenantId}, ${req.params.id}, ${tok.hash}::bytea, ${`{${req.body.roles.join(',')}}`}::app.party_role[],
                ${req.body.recipientPhoneLast4 ?? null}, now() + make_interval(hours => ${LINK_TTL_HOURS}), ${req.auth!.sub})
              returning id, expires_at::text`),
            )[0]!;
            if (c.status === 'draft')
              await tx.execute(sql`update app.claim set status = 'awaiting_signature' where id = ${req.params.id}`);
            await audit(tx, req, {
              action: 'sigreq_create',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'signature_request',
              entityId: r.id,
            });
            return r;
          })
          .catch((e: unknown) => {
            if ((e as { cause?: { code?: string } }).cause?.code === '23505')
              throw new HttpError(409, 'link_open', '이 청구에 아직 열린 링크가 있습니다. 회수한 뒤 새로 보내 주세요.');
            if ((e as { cause?: { code?: string } }).cause?.code === '42501')
              throw new HttpError(403, 'forbidden', '권한이 없습니다.');
            if ((e as { cause?: { code?: string } }).cause?.code === 'BZT01')
              throw new HttpError(409, 'targets_required', '청구할 보험사를 먼저 고르세요.');
            throw e;
          });
        return reply.status(201).send({
          requestId: out.id,
          link: `${deps.webBaseUrl}/sign#t=${tok.raw}`,
          expiresAt: new Date(out.expires_at).toISOString(),
        });
      },
    );

    app.get(
      '/claims/:id/signing-links',
      {
        preHandler: pre,
        schema: {
          operationId: 'listSigningLinks',
          tags: ['signing'],
          params: z.object({ id: z.uuid() }),
          response: { 200: z.object({ items: z.array(LinkOut) }) },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const items = await deps.db.tenant(ctxOf(req), async (tx) =>
          rowsOf<z.infer<typeof LinkOut>>(
            await tx.execute(sql`select id, roles::text[] as roles, case when status in ('pending','opened') and expires_at <= now() then 'expired' else status::text end as status, attempts, max_attempts as "maxAttempts",
                                        expires_at::text as "expiresAt", opened_at::text as "openedAt", submitted_at::text as "submittedAt"
                                   from app.signature_request where claim_id = ${req.params.id} order by created_at desc`),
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
      '/signing-links/:id/revoke',
      {
        preHandler: pre,
        schema: {
          operationId: 'revokeSigningLink',
          tags: ['signing'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'signing_link.revoke', now());
        const n = await deps.db.tenant(
          ctxOf(req),
          async (tx) =>
            rowsOf(
              await tx.execute(
                sql`update app.signature_request set status = 'revoked' where id = ${req.params.id} and status in ('pending','opened') returning id`,
              ),
            ).length,
        );
        if (n !== 1) throw new HttpError(404, 'not_found', '회수할 수 있는 링크가 없습니다.');
        return reply.status(204).send(null);
      },
    );

    // ───────── 고객 쪽(로그인 없음) ─────────
    const publicLimit = (req: FastifyRequest, reply: Parameters<typeof enforce>[1]) =>
      enforce(limiter, reply, [{ key: `sign:ip:${ipOf(req)}`, rule: { max: 120, windowSec: 15 * 60 } }]);
    // 거부된 호출의 트랜잭션은 되돌려져 sigreq_lock 이 쓴 만료 표시도 사라진다 — 만료된 링크가 열린 링크 자리를 계속 차지하지 않게
    // 따로 커밋하는 정리 호출로 만료만 남긴다(실패해도 응답은 같다)
    const settle = (token: string) =>
      deps.db
        .anon((tx) => tx.execute(sql`select app.sigreq_settle(${hashToken(token)}::bytea)`))
        .catch(() => app.log.warn({ sigreqSettle: 'failed' }, 'signing link settle failed'));
    const callDb = <T>(fn: Parameters<typeof deps.db.anon<T>>[0], token?: string) =>
      deps.db.anon(fn).catch(async (e: unknown) => {
        if (['P0001', 'BZS01', 'BZR01'].includes((e as { cause?: { code?: string } }).cause?.code ?? '')) {
          if (token) await settle(token);
          throw UNUSABLE();
        }
        throw e;
      });

    app.post(
      '/public/sign/open',
      {
        schema: {
          operationId: 'publicSignOpen',
          tags: ['public-sign'],
          body: z.object({ token: Token }),
          response: {
            200: z.object({
              status: z.string(),
              roles: z.array(z.string()),
              insuredName: z.string(),
              insurers: z.array(z.string()),
              expiresAt: z.string(),
              remainingAttempts: z.number().int(),
              verified: z.boolean(),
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
              roles: string[];
              insured_name_masked: string;
              insurers: string[];
              expires_at: string;
              remaining_attempts: number;
              verified: boolean;
            }>(await tx.execute(sql`select * from app.sigreq_open(${hashToken(req.body.token)}::bytea)`))[0]!,
        );
        return {
          status: r.status,
          roles: r.roles,
          insuredName: r.insured_name_masked,
          insurers: r.insurers,
          expiresAt: new Date(r.expires_at).toISOString(),
          remainingAttempts: r.remaining_attempts,
          verified: r.verified,
        };
      },
    );

    app.post(
      '/public/sign/verify',
      {
        schema: {
          operationId: 'publicSignVerify',
          tags: ['public-sign'],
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
                sql`select * from app.sigreq_verify(${hashToken(req.body.token)}::bytea, ${req.body.birthDate}::date)`,
              ),
            )[0]!,
        );
        return { ok: r.ok, status: r.status, remainingAttempts: r.remaining_attempts };
      },
    );

    app.post(
      '/public/sign/keys',
      {
        schema: {
          operationId: 'publicSignKeys',
          tags: ['public-sign'],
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
            }>(await tx.execute(sql`select * from app.sigreq_recipient_keys(${hashToken(req.body.token)}::bytea)`)),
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

    app.post(
      '/public/sign/submit',
      {
        // 서명 최대치(SUBMIT_BODY_LIMIT 참고)를 받도록 전역 1MB 보다 넓힌다
        bodyLimit: SUBMIT_BODY_LIMIT,
        schema: {
          operationId: 'publicSignSubmit',
          tags: ['public-sign'],
          body: z.object({
            token: Token,
            dataKey: DataKeyBundle,
            signatures: z
              .array(
                z.object({
                  role: z.enum(PARTY_ROLES),
                  signerName: z.string().trim().min(1).max(50),
                  previewSha256: z.string().regex(/^[0-9a-f]{64}$/),
                  image: B64,
                  sizeBytes: z.number().int().min(1).max(MAX_SIGNATURE_BYTES),
                }),
              )
              .min(1)
              .max(MAX_SIGNATURES),
          }),
          response: { 200: z.object({ claimStatus: z.string(), signedRoles: z.array(z.string()) }) },
        },
      },
      async (req, reply) => {
        publicLimit(req, reply);
        const b = req.body;
        const sigs: { s: (typeof b.signatures)[number]; env: Buffer; key: string }[] = [];
        for (const s of b.signatures) {
          const env = fromB64url(s.image);
          let h: ReturnType<typeof readEnvelopeHeader>;
          try {
            h = readEnvelopeHeader(env);
          } catch {
            throw new HttpError(400, 'bad_envelope', '서명 이미지 암호문 형식이 올바르지 않습니다.');
          }
          if (h.fieldTypeId !== ENC_FIELD_TYPE_IDS.file || h.dekId !== b.dataKey.id.toLowerCase())
            throw new HttpError(400, 'bad_envelope', '서명 이미지 암호문의 종류나 키가 맞지 않습니다.');
          sigs.push({ s, env, key: `s/${randomUUID()}` });
        }
        // R03d(A-5): 저장소에 쓰기 전에 링크가 있고 opened·verified(만료·잠금 아님)인지 확인한다(아니면 put 없이 400 link_unusable).
        // 확인 뒤 상태가 바뀌면 sigreq_submit이 행을 잠그고 다시 검사해 거부한다(그때만 고아 객체가 남는다).
        await callDb(async (tx) => {
          await tx.execute(sql`select 1 from app.sigreq_recipient_keys(${hashToken(b.token)}::bytea)`);
        }, b.token);
        // 저장소 먼저(무작위 키, 암호문) → DB 가 커밋하지 않은 것이 확실할 때만 올린 객체를 지운다(평문 없음).
        // 결과를 모르거나 지우기가 실패하거나 프로세스가 그 사이 죽으면 고아 객체가 남는다(암호문이라 노출 위험 없음)
        const put: string[] = [];
        const cleanup = () =>
          Promise.all(
            put.map((k) =>
              deps.objectStore
                .delete(k)
                .catch(() => req.log.warn({ orphanCleanup: 'failed' }, 'signature orphan delete failed')),
            ),
          );
        try {
          for (const x of sigs) {
            await deps.objectStore.put(x.key, x.env);
            put.push(x.key);
          }
        } catch (e) {
          await cleanup(); // DB 를 부르기 전이라 참조하는 행이 없다
          throw e;
        }
        let r: { claim_status: string; signed_roles: string[] };
        try {
          r = await deps.db.anon(
            async (tx) =>
              rowsOf<{ claim_status: string; signed_roles: string[] }>(
                await tx.execute(sql`select * from app.sigreq_submit(${hashToken(b.token)}::bytea, ${b.dataKey.id}::uuid, ${b.dataKey.generation},
                ${JSON.stringify(b.dataKey.wraps.map((w) => ({ device_key_id: w.deviceKeyId, alg: w.alg, enc: fromB64url(w.enc).toString('hex'), wrapped_dek: fromB64url(w.wrappedDek).toString('hex') })))}::jsonb,
                ${JSON.stringify(sigs.map((x) => ({ role: x.s.role, signer_name: x.s.signerName, preview_sha256: x.s.previewSha256, storage_key: x.key, mime: 'image/png', size_bytes: x.s.sizeBytes, cipher_bytes: x.env.length, sha256_cipher: sha256(x.env).toString('hex') })))}::jsonb)`),
              )[0]!,
          );
        } catch (e) {
          // 서버가 오류 응답(ErrorResponse: severity + SQLSTATE)으로 거부했으면 트랜잭션은 커밋되지 않았다 → 지운다.
          // 연결 끊김(ECONNRESET·ETIMEDOUT·EPIPE 처럼 Node code 만 있는 오류)이면 커밋 직후 응답만 잃었을 수 있어
          // (커밋된 서명 행이 이 객체를 가리킴) 남겨 둔다. pg·PGlite 모두 서버 오류에 severity 를 채운다
          const cause = (e as { cause?: { code?: unknown; severity?: unknown } }).cause;
          const serverRejected =
            typeof cause?.severity === 'string' && typeof cause.code === 'string' && /^[0-9A-Z]{5}$/.test(cause.code);
          const code = serverRejected ? (cause!.code as string) : undefined;
          if (serverRejected) await cleanup();
          else
            req.log.warn(
              { orphanCleanup: 'skipped_unknown_outcome' },
              'signature submit outcome unknown; objects kept',
            );
          if (code === 'P0001') {
            await settle(b.token);
            throw UNUSABLE();
          }
          throw e;
        }
        return { claimStatus: r.claim_status, signedRoles: r.signed_roles };
      },
    );
  };
}
