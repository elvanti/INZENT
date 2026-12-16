// 암호문 파일(첨부·증권·동의서 스캔·서명 이미지 등, TASK-065·064·047 공통). 파일 본문은 브라우저가 DEK로 봉투 암호화(항목 종류 7 'file')한
// 바이트만 온다 — 서버는 평문을 보지 않는다. 등록(메타 + DEK 래핑본) → 본문 업로드 2단계.
// - 등록: file_object 행(DB가 강제: DEK = 파일 소유자의 active DEK, 같은 조직 구성원 소유, 가시성·쓰기 범위)
// - 업로드: 길이·sha256이 등록값과 같고 봉투 헤더(형식·종류 7·DEK id = 등록 DEK)가 맞아야 저장. 같은 내용 재업로드는 멱등
// - 내려받기: 파일이 보이는 사람에게 암호문 그대로(복호화 키는 민감 경로 GET /v1/files/:id/key — 소유자 기기 + 최근 MFA)
// 청구 문서(claim_document 용도)는 민감 경로(bz_crypto)에서만 등록한다(0008) — 여기서는 받지 않는다.
import { randomUUID } from 'node:crypto';
import { readEnvelopeHeader } from '@inzent/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { sha256 } from '@inzent/server-core';
import { audit } from '../../audit.js';
import { rowsOf, pgCause } from '../../db.js';
import { DataKeyBundle, insertDataKey, mapKeyError } from '../../keys.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

const FILE_MAX_BYTES = 20 * 1024 * 1024;
// v1 봉투의 헤더와 인증 태그는 원본 크기 한도에서 제외한다.
const ENVELOPE_BYTES = 33 + 16;
const CIPHER_MAX_BYTES = FILE_MAX_BYTES + ENVELOPE_BYTES;
const PURPOSES = [
  'claim_attachment',
  'policy_certificate',
  'consent_evidence',
  'id_card',
  'signature_image',
  'excel_import',
  'thumbnail',
  'unclaimed_decisions',
] as const;

export function fileRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    // 본문 업로드용: 원시 바이트(이 플러그인 안에서만)
    app.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: CIPHER_MAX_BYTES },
      (_req, body, done) => done(null, body),
    );
    const writer = (req: FastifyRequest) => {
      const ok = ['claim.write', 'customer.write', 'policy.write'].some((p) => {
        try {
          permit(req, p, now());
          return true;
        } catch {
          return false;
        }
      });
      if (!ok) throw new HttpError(403, 'forbidden', '권한이 없습니다.');
    };

    app.post(
      '/files',
      {
        preHandler: pre,
        schema: {
          operationId: 'registerFile',
          tags: ['files'],
          body: z
            .object({
              purpose: z.enum(PURPOSES),
              mime: z
                .string()
                .regex(/^[a-z]+\/[a-z0-9.+-]+$/)
                .max(100),
              sizeBytes: z.number().int().min(0).max(FILE_MAX_BYTES),
              cipherBytes: z.number().int().min(ENVELOPE_BYTES).max(CIPHER_MAX_BYTES),
              sha256Cipher: z.string().regex(/^[0-9a-f]{64}$/),
              pageCount: z.number().int().min(1).max(50).optional(),
              /** assistant 대리 업로드: 배정 planner(파일 소유자 = 복호화 주체) */
              ownerUserId: z.uuid().optional(),
              dataKey: DataKeyBundle.optional(),
              dataKeyId: z.uuid().optional(),
            })
            .refine((b) => !!b.dataKey !== !!b.dataKeyId, 'dataKey 또는 dataKeyId 하나'),
          response: { 201: z.object({ fileId: z.uuid(), uploadPath: z.string() }) },
        },
      },
      async (req, reply) => {
        writer(req);
        const b = req.body;
        const owner = b.ownerUserId ?? req.auth!.sub;
        const dataKeyId = (b.dataKey?.id ?? b.dataKeyId)!;
        const sha = Buffer.from(b.sha256Cipher, 'hex');
        let id: string = randomUUID();
        try {
          await deps.db.tenant(ctxOf(req), async (tx) => {
            // 멱등(I-4): 자연 키 = (DEK, 암호문 sha256). AES-GCM 무작위 nonce 라 다른 업로드는 암호문이 다르므로, 같은 키·같은 암호문은
            // 같은 업로드의 재전송이다. DEK 단위로 직렬화한 뒤 이미 등록된 파일이 있으면 새 행(·DEK)을 만들지 않고 그 fileId 를 돌려준다
            await tx.execute(
              sql`select pg_advisory_xact_lock(hashtextextended(${`file_register:${dataKeyId.toLowerCase()}`}, 0))`,
            );
            const prev = rowsOf<{
              id: string;
              owner: string;
              purpose: string;
              mime: string;
              size: string;
              cipher: string;
            }>(
              await tx.execute(sql`select id, owner_user_id as owner, purpose::text as purpose, mime, size_bytes::text as size,
                  cipher_bytes::text as cipher from app.file_object
                where data_key_id = ${dataKeyId} and sha256_cipher = ${sha}::bytea and deleted_at is null`),
            )[0];
            if (prev) {
              const same =
                prev.owner === owner &&
                prev.purpose === b.purpose &&
                prev.mime === b.mime &&
                Number(prev.size) === b.sizeBytes &&
                Number(prev.cipher) === b.cipherBytes;
              if (!same) throw new HttpError(409, 'file_conflict', '같은 암호문이 다른 정보로 이미 등록되어 있습니다.');
              id = prev.id;
              return;
            }
            if (b.dataKey) await insertDataKey(tx, req, owner, b.dataKey);
            await tx.execute(sql`insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes,
                data_key_id, sha256_cipher, page_count)
              values (${id}, ${req.tenant!.tenantId}, ${owner}, ${b.purpose}::app.file_purpose, ${`t/${req.tenant!.tenantId}/${randomUUID()}`},
                ${b.mime}, ${b.sizeBytes}, ${b.cipherBytes}, ${dataKeyId}, ${sha}::bytea,
                ${b.pageCount ?? null})`);
          });
        } catch (e) {
          if (e instanceof HttpError) throw e;
          mapKeyError(e);
          // I-4: DEK id 가 이미 있는데 이 요청자에게 보이는 같은 파일이 없다(다른 용도에 쓰인 DEK, 또는 보이지 않는 파일). 500 대신 409
          if (pgCause(e).code === '23505' && pgCause(e).constraint === 'data_key_pkey')
            throw new HttpError(
              409,
              'data_key_exists',
              '이 암호화 키는 이미 등록되어 있습니다. 파일을 새로 암호화해 주세요.',
            );
          if (pgCause(e).code === '23505' && pgCause(e).constraint === 'file_once')
            throw new HttpError(409, 'file_conflict', '같은 파일이 이미 등록되어 있습니다.');
          if (pgCause(e).code === '42501')
            throw new HttpError(403, 'forbidden', '이 담당자로 파일을 등록할 수 없습니다.');
          if (pgCause(e).code === 'P0001')
            throw new HttpError(409, 'bad_data_key', '암호화 키가 파일 소유자의 현재 키가 아닙니다.');
          throw e;
        }
        return reply.status(201).send({ fileId: id, uploadPath: `/v1/files/${id}/content` });
      },
    );

    app.put(
      '/files/:id/content',
      {
        preHandler: pre,
        bodyLimit: CIPHER_MAX_BYTES,
        schema: {
          operationId: 'uploadFileContent',
          tags: ['files'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        writer(req);
        const body = req.body as unknown;
        if (!Buffer.isBuffer(body))
          throw new HttpError(415, 'octet_stream_required', 'application/octet-stream 본문이 필요합니다.');
        const f = await deps.db.tenant(
          ctxOf(req),
          async (tx) =>
            rowsOf<{ key: string; bytes: number; sha: Uint8Array; dek: string; purpose: string; own: boolean }>(
              await tx.execute(sql`select storage_key as key, cipher_bytes::int as bytes, sha256_cipher as sha, data_key_id as dek, purpose::text as purpose,
                                          owner_user_id = app.current_user_id() as own
                                   from app.file_object where id = ${req.params.id} and deleted_at is null and app.owner_writable(owner_user_id)`),
            )[0],
        );
        // 청구 문서 본문은 문서를 만든 소유 planner 본인만 올린다(문서 행은 민감 경로에서 등록)
        if (!f || (f.purpose === 'claim_document' && !f.own))
          throw new HttpError(404, 'not_found', '파일을 찾을 수 없습니다.');
        if (body.length !== f.bytes || !sha256(body).equals(Buffer.from(f.sha)))
          throw new HttpError(400, 'content_mismatch', '등록한 크기·해시와 본문이 다릅니다.');
        let h: ReturnType<typeof readEnvelopeHeader>;
        try {
          h = readEnvelopeHeader(body);
        } catch {
          throw new HttpError(400, 'bad_envelope', '파일 암호문 형식이 올바르지 않습니다.');
        }
        if (h.fieldTypeId !== ENC_FIELD_TYPE_IDS.file || h.dekId !== f.dek)
          throw new HttpError(400, 'bad_envelope', '파일 암호문의 종류나 키가 등록값과 다릅니다.');
        await deps.objectStore.put(f.key, body);
        return reply.status(204).send(null);
      },
    );

    app.get(
      '/files/:id/content',
      {
        preHandler: pre,
        schema: { operationId: 'downloadFileContent', tags: ['files'], params: z.object({ id: z.uuid() }) },
      },
      async (req, reply) => {
        // 본문을 실제로 읽은 경우에만 감사를 남긴다(없는 객체 404 를 '다운로드'로 기록하지 않게). 감사가 실패하면 본문을 주지 않는다
        const bytes = await deps.db.tenant(ctxOf(req), async (tx) => {
          const r = rowsOf<{ key: string }>(
            await tx.execute(
              sql`select storage_key as key from app.file_object where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          const b = r ? await deps.objectStore.get(r.key) : null;
          if (b)
            await audit(tx, req, {
              action: 'download',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'file_object',
              entityId: req.params.id,
            });
          return b;
        });
        if (!bytes) throw new HttpError(404, 'not_found', '파일을 찾을 수 없습니다.');
        return reply.type('application/octet-stream').header('cache-control', 'no-store').send(Buffer.from(bytes));
      },
    );
  };
}
