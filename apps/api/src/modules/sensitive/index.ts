// 민감 경로(D-024, schema §4-1, 경계 R9). 이 모듈만 암호문 열을 다룬다 — 서버는 평문을 보지도 만들지도 않는다.
// 쓰기(TASK-046): 브라우저가 새 DEK로 암호화한 봉투 + 그 DEK를 소유 planner의 active 기기 전부에 래핑한 본을 한 트랜잭션으로 낸다.
//   서버는 봉투 헤더만 검사(crypto-core readEnvelopeHeader: 형식·알고리즘·필드 종류·DEK id)하고, 나머지는 DB가 강제한다
//   (DEK = 행 소유자의 active DEK, 래핑본이 active 기기 전부를 덮어야 커밋, 주민번호 저장 플래그 N1).
// 읽기(TASK-033 문지기 일부): access의 dev(이 세션의 기기)가 있어야 하고 최근 MFA(5분)가 필요하다(customer.sensitive.read).
//   bz_crypto 풀로 소유 planner 본인 행만 읽고, 요청 기기 앞 래핑본만 돌려준다 — 다른 기기 래핑본·DEK 원문은 응답에 없다.
import { readEnvelopeHeader } from '@bozone/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url } from '../../auth/crypto.js';
import { audit } from '../../audit.js';
import { B64, DataKeyBundle, insertDataKey, mapKeyError } from '../../keys.js';
import { rowsOf } from '../../db.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { isMfaFresh, permit, requireTenant } from '../../plugins/tenant.js';

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};
function mapDbError(e: unknown): never {
  const c = pg(e);
  if (e instanceof HttpError) throw e;
  if (c.code === '23514' && c.message?.includes('customer_rrn_storage'))
    throw new HttpError(400, 'rrn_storage_disabled', '이 조직은 주민번호 전체 저장을 켜지 않았습니다(N1).');
  mapKeyError(e);
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '이 고객의 민감정보를 바꿀 권한이 없습니다.');
  if (c.code === '23505' || c.code === '23503' || c.code === '23514')
    throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

/** 봉투 헤더 검사: 형식·알고리즘(crypto-core), 필드 종류, DEK id(새 DEK와 같아야) */
function checkEnvelope(b64: string, fieldType: keyof typeof ENC_FIELD_TYPE_IDS, dekId: string | null): Buffer {
  const raw = fromB64url(b64);
  let h: ReturnType<typeof readEnvelopeHeader>;
  try {
    h = readEnvelopeHeader(raw);
  } catch {
    throw new HttpError(400, 'bad_envelope', '암호문 형식이 올바르지 않습니다.');
  }
  if (h.fieldTypeId !== ENC_FIELD_TYPE_IDS[fieldType])
    throw new HttpError(400, 'bad_envelope', '암호문의 항목 종류가 맞지 않습니다.');
  if (dekId && h.dekId !== dekId.toLowerCase())
    throw new HttpError(400, 'bad_envelope', '암호문의 키가 함께 낸 키와 다릅니다.');
  return raw;
}

export function sensitiveRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    // 고객 민감 필드 쓰기(주민번호 13자리·병력 메모). null이면 지움, 생략하면 그대로.
    app.put(
      '/customers/:id/sensitive',
      {
        preHandler: pre,
        schema: {
          operationId: 'putCustomerSensitive',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            version: z.number().int().positive(),
            dataKey: DataKeyBundle.optional(),
            rrnEnc: B64.nullable().optional(),
            medicalNoteEnc: B64.nullable().optional(),
          }),
          response: {
            200: z.object({
              id: z.uuid(),
              version: z.number().int(),
              hasRrn: z.boolean(),
              hasMedicalNote: z.boolean(),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const b = req.body;
        const dekId = b.dataKey?.id ?? null;
        const rrn = b.rrnEnc ? checkEnvelope(b.rrnEnc, 'rrn', dekId) : b.rrnEnc;
        const med = b.medicalNoteEnc ? checkEnvelope(b.medicalNoteEnc, 'medical_note', dekId) : b.medicalNoteEnc;
        if (rrn === undefined && med === undefined)
          throw new HttpError(400, 'nothing_to_write', '바꿀 민감 항목이 없습니다.');
        return deps.db
          .tenant(ctxOf(req), async (tx) => {
            const cur = rowsOf<{ owner: string; version: number }>(
              await tx.execute(
                sql`select owner_user_id as owner, version from app.customer where id = ${req.params.id} and deleted_at is null`,
              ),
            )[0];
            if (!cur) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
            if (b.dataKey) await insertDataKey(tx, req, cur.owner, b.dataKey);
            const r = rowsOf<{ id: string; version: number; hasRrn: boolean; hasMedicalNote: boolean }>(
              // updated_at·version은 트리거가 올린다(bz_app UPDATE 권한 밖)
              await tx.execute(sql`update app.customer set ${sql.join(
                [
                  ...(rrn !== undefined ? [sql`rrn_enc = ${rrn}::bytea`] : []),
                  ...(med !== undefined ? [sql`medical_note_enc = ${med}::bytea`] : []),
                ],
                sql`, `,
              )}
                where id = ${req.params.id} and version = ${b.version}
                returning id, version, true as "hasRrn", true as "hasMedicalNote"`),
            )[0];
            if (!r)
              throw new HttpError(
                cur.version !== b.version ? 409 : 403,
                cur.version !== b.version ? 'version_conflict' : 'forbidden',
                '수정할 수 없습니다.',
              );
            return {
              id: r.id,
              version: r.version,
              hasRrn: rrn !== undefined ? rrn !== null : true,
              hasMedicalNote: med !== undefined ? med !== null : true,
            };
          })
          .catch(mapDbError);
      },
    );

    // 고객 민감 필드 읽기: 이 세션 기기 앞 래핑본과 암호문. 브라우저가 기기 개인키로 풀어 복호화한다.
    app.get(
      '/customers/:id/sensitive',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCustomerSensitive',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          response: {
            200: z.object({
              rrnEnc: z.string().nullable(),
              medicalNoteEnc: z.string().nullable(),
              wraps: z.array(
                z.object({ dataKeyId: z.uuid(), alg: z.string(), enc: z.string(), wrappedDek: z.string() }),
              ),
            }),
          },
        },
      },
      async (req) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        permit(req, 'customer.sensitive.read', now()); // 민감 권한: 최근 MFA 필요(mfa_required)
        if (!isMfaFresh(a.mfa_at, now())) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        const out = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const c = rowsOf<{ rrn: Uint8Array | null; med: Uint8Array | null }>(
            await tx.execute(
              sql`select rrn_enc as rrn, medical_note_enc as med from app.customer where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          if (!c) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
          const dekIds = [c.rrn, c.med].filter((x): x is Uint8Array => !!x).map((x) => readEnvelopeHeader(x).dekId);
          const wraps = dekIds.length
            ? rowsOf<{ dataKeyId: string; alg: string; enc: Uint8Array; wrappedDek: Uint8Array }>(
                await tx.execute(sql`select data_key_id as "dataKeyId", alg, enc, wrapped_dek as "wrappedDek" from app.data_key_wrap
                                      where data_key_id in (${sql.join(
                                        [...new Set(dekIds)].map((d) => sql`${d}`),
                                        sql`, `,
                                      )})`),
              )
            : [];
          await audit(tx, req, {
            action: 'sensitive_fetch',
            tenantId: req.tenant!.tenantId,
            actorId: a.sub,
            entityType: 'customer',
            entityId: req.params.id,
          });
          return { c, wraps };
        });
        return {
          rrnEnc: out.c.rrn ? b64url(out.c.rrn) : null,
          medicalNoteEnc: out.c.med ? b64url(out.c.med) : null,
          wraps: out.wraps.map((w) => ({
            dataKeyId: w.dataKeyId,
            alg: w.alg,
            enc: b64url(w.enc),
            wrappedDek: b64url(w.wrappedDek),
          })),
        };
      },
    );

    // 파일 복호화 키: 이 세션 기기 앞 래핑본(파일 소유 planner 본인, 최근 MFA). 파일 본문은 GET /v1/files/:id/content
    app.get(
      '/files/:id/key',
      {
        preHandler: pre,
        schema: {
          operationId: 'getFileKey',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          response: {
            200: z.object({ dataKeyId: z.uuid(), alg: z.string(), enc: z.string(), wrappedDek: z.string() }),
          },
        },
      },
      async (req) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        if (!isMfaFresh(a.mfa_at, now())) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        const w = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const r = rowsOf<{ dataKeyId: string; alg: string; enc: Uint8Array; wrappedDek: Uint8Array }>(
            await tx.execute(sql`select w.data_key_id as "dataKeyId", w.alg, w.enc, w.wrapped_dek as "wrappedDek"
                                   from app.file_object f join app.data_key_wrap w on w.data_key_id = f.data_key_id
                                  where f.id = ${req.params.id} and f.deleted_at is null`),
          )[0];
          if (r)
            await audit(tx, req, {
              action: 'sensitive_fetch',
              tenantId: req.tenant!.tenantId,
              actorId: a.sub,
              entityType: 'file_object',
              entityId: req.params.id,
            });
          return r;
        });
        if (!w) throw new HttpError(404, 'not_found', '이 기기로 열 수 있는 파일이 아닙니다.');
        return { dataKeyId: w.dataKeyId, alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) };
      },
    );
  };
}
