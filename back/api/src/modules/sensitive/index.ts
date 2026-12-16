// 민감 경로(D-060 ③, schema §11, 경계 R9). 평문을 만드는 코드는 이 모듈(service.ts) 하나다.
// 진료 메모·고객 계좌번호는 평문 칸이다(0054, 2026-12-10 사용자 결정). 옛 암호문은 브라우저가 풀어 옮길 때까지 읽기만 남긴다.
// 서버 경로(SE-06): 고객 주민번호, 청구 민감 템플릿 값은 평문으로 받아 api 가 테넌트 DEK 로 암호화해 저장하고,
//   응답은 기본 마스킹(GET …/sensitive-view). 전체값(view=full)은 K7 게이트(service.assertFullView) 뒤에만, 매번 sensitive_full_view 감사.
// 옛 브라우저 경로(D-024, 전환기 — SE-17 front 전환·SE-20 제거 전까지): 브라우저가 기기 래핑 DEK 로 만든 봉투 + 래핑본을 받는 쓰기와
//   요청 기기 앞 래핑본을 돌려주는 읽기. 서버는 봉투 헤더만 검사한다. 한 요청에 두 경로를 섞을 수 없다.
import { readEnvelopeHeader } from '@inzent/crypto-core';
import { deriveFromRrn, ENC_FIELD_TYPE_IDS, maskRrn, roleCan, type PARTY_ROLES } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url } from '@inzent/server-core';
import { audit } from '../../audit.js';
import { B64, DataKeyBundle, insertDataKey, mapKeyError } from '../../keys.js';
import { createHash, randomUUID } from 'node:crypto';
import type { TenantCtx } from '@inzent/db';
import { rowsOf, type DbRunner, type Tx, pgCause } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { requireSignatures } from '../claim-parties/index.js';
import { HttpError } from '../../http-error.js';
import { isMfaFresh, permit, requireTenant } from '../../plugins/tenant.js';
import { assertFullView, auditFullView, closeSensitive, maskValue, openField, sealField } from './service.js';

// 공개 면은 암호화(쓰기)와 종료만. 평문을 만드는 openField·키링은 내보내지 않는다 — 복호화는 이 모듈의 라우트가
// K7 게이트·감사를 거쳐서만 한다(D-060 ③, SE-06 리뷰 M1). 내부 파일 직접 import 는 경계 R9 lint 가 막는다.
export { closeSensitive, sealField } from './service.js';

function mapDbError(e: unknown): never {
  const c = pgCause(e);
  if (e instanceof HttpError) throw e;
  if (c.code === 'BZS01') throw new HttpError(409, 'signatures_missing', '필수 당사자마다 서명을 받아 주세요.');
  if (c.code === '23514' && c.message?.includes('customer_rrn_storage'))
    throw new HttpError(400, 'rrn_storage_disabled', '이 조직은 주민번호 전체 저장을 켜지 않았습니다(N1).');
  if (c.code === '23514' && c.message?.includes('customer_account_storage'))
    throw new HttpError(400, 'account_storage_disabled', '이 조직은 고객 계좌 저장을 켜지 않았습니다.');
  mapKeyError(e);
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '이 고객의 민감정보를 바꿀 권한이 없습니다.');
  if (c.code === 'P0001')
    throw new HttpError(409, 'rule_violation', '청구·문서 규칙에 맞지 않습니다(서명 전 문서 등록 등).');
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

/**
 * 청구 민감 템플릿 값(D-053 T2-1, claim.values_enc) 쓰기 조각(claims 라우트가 생성·수정 SQL에 끼운다). 암호문 열 이름은 이 모듈에만 둔다(R9).
 * 봉투 헤더(형식·항목 종류 claim_values·함께 낸 DEK id)만 검사하고, 소유자·테넌트·active DEK·분실 유예는 DB(assert_dek_owner)가 강제한다.
 * undefined = 바꾸지 않음, null = 지움.
 */
export function claimValuesEncWrite(b64: string | null | undefined, dekId: string | null) {
  if (b64 === undefined) return null;
  const v = b64 === null ? null : checkEnvelope(b64, 'claim_values', dekId);
  return { envelope: v, column: sql`, values_enc`, value: sql`, ${v}::bytea`, set: sql`, values_enc = ${v}::bytea` };
}

/** 고객 수정 SQL 에 끼우는 '저장된 주민번호 13자리 지우기' 조각(앞6·뒤1이 바뀌었을 때). 암호문 열 이름은 이 모듈에만 둔다(R9) */
/** 세션 MFA(로그인 때 한 2단계 인증)로 키를 내주는 파일: 고객 링크 제출본·미청구 판정(2026-12-11),
 *  청구서 PDF 만들기가 여는 서명 이미지·청구 첨부(2026-12-15 사용자 결정) */
const SESSION_MFA_FILE_PURPOSES: ReadonlySet<string> = new Set([
  'unclaimed_input',
  'unclaimed_decisions',
  'signature_image',
  'claim_attachment',
]);

/** 로그인 때 2단계 인증을 했는지만 본다(최근 5분은 보지 않는다). 청구서 PDF 만들기 경로용(2026-12-15 사용자 결정) */
const hasSessionMfa = (a: { mfa_at: number | null }) => a.mfa_at != null;

const dataKeyConflict = () =>
  new HttpError(409, 'data_key_conflict', '이미 다른 내용으로 등록된 키입니다. 다시 시도해 주세요.');

export const clearStoredRrn = () => sql`, rrn_enc = null`;

/** 진료 메모 평문 쓰기(0054)에 끼우는 '옛 메모 암호문 비우기' 조각. 암호문 열 이름은 이 모듈에만 둔다(R9) */
export const clearLegacyMedicalNote = () => sql`, medical_note_enc = null`;

/**
 * 청구 민감 템플릿 값 서버 암호화 쓰기 조각(SE-06). sensitive = 민감 필드만 모은 값(undefined = 바꾸지 않음, 빈 객체 = 지움).
 * 업무 트랜잭션 밖에서 부른다(키를 빌린다). 결과를 claims 라우트가 생성·수정 SQL 에 끼운다.
 */
export async function sealClaimValues(
  deps: AuthDeps,
  tenantId: string,
  sensitive: Record<string, unknown> | undefined,
) {
  if (sensitive === undefined) return null;
  const v = Object.keys(sensitive).length
    ? await sealField(deps, tenantId, 'claim_values', JSON.stringify(sensitive))
    : null;
  return { column: sql`, values_enc`, value: sql`, ${v}::bytea`, set: sql`, values_enc = ${v}::bytea` };
}

/** 대면 서명 행 삽입(claim-files가 부른다). 서명 획 봉투는 서명 이미지와 같은 DEK·항목 종류 signature_stroke인지 헤더만 검사. */
type PartyRole = (typeof PARTY_ROLES)[number];
export interface InPersonSignatureInput {
  tenantId: string;
  claimId: string;
  partyRole: PartyRole;
  signerName: string;
  imageFileId: string;
  imageDataKeyId: string;
  previewSha256: string;
  consentDocumentIds: string[];
  strokeEnc?: string;
  ip: string;
  userAgent: string | null;
}
export interface InPersonSignatureRow {
  id: string;
  partyRole: PartyRole;
  signerName: string;
  method: string;
  imageFileId: string;
  signedAt: string;
  invalidatedAt: string | null;
}
export async function insertInPersonSignature(tx: Tx, i: InPersonSignatureInput): Promise<InPersonSignatureRow> {
  let stroke: Buffer | null = null;
  if (i.strokeEnc) {
    stroke = fromB64url(i.strokeEnc);
    let h: ReturnType<typeof readEnvelopeHeader>;
    try {
      h = readEnvelopeHeader(stroke);
    } catch {
      throw new HttpError(400, 'bad_envelope', '서명 획 암호문 형식이 올바르지 않습니다.');
    }
    if (h.fieldTypeId !== ENC_FIELD_TYPE_IDS.signature_stroke || h.dekId !== i.imageDataKeyId.toLowerCase())
      throw new HttpError(400, 'bad_envelope', '서명 획 암호문의 종류나 키가 서명 이미지와 맞지 않습니다.');
  }
  return rowsOf<InPersonSignatureRow>(
    await tx.execute(sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, stroke_enc, preview_sha256,
                           consent_document_ids, ip, user_agent, signed_at)
      values (${i.tenantId}, ${i.claimId}, ${i.partyRole}::app.party_role, ${i.signerName}, 'in_person', ${i.imageFileId},
        ${stroke}::bytea, ${Buffer.from(i.previewSha256, 'hex')}::bytea, ${`{${i.consentDocumentIds.join(',')}}`}::uuid[], ${i.ip}::inet,
        ${i.userAgent}, now())
      returning id, party_role::text as "partyRole", signer_name as "signerName", method, image_file_id as "imageFileId",
        signed_at::text as "signedAt", invalidated_at::text as "invalidatedAt"`),
  )[0]!;
}

/** 기기 재래핑(D-053 T1-1)용: 요청 세션 기기(ctx.deviceId = access dev) 앞 래핑본. 소유자 본인 DEK만, 테넌트 하나씩(bz_crypto own_device_wrap). */
export interface DeviceWrap {
  dataKeyId: string;
  alg: string;
  enc: Uint8Array;
  wrappedDek: Uint8Array;
}
export async function ownDeviceWraps(
  db: DbRunner,
  ctx: TenantCtx & { deviceId: string },
  dataKeyIds: string[],
): Promise<DeviceWrap[]> {
  if (!dataKeyIds.length) return [];
  return db.crypto(ctx, async (tx) =>
    rowsOf<DeviceWrap>(
      await tx.execute(sql`select w.data_key_id as "dataKeyId", w.alg, w.enc, w.wrapped_dek as "wrappedDek"
                             from app.data_key_wrap w join app.data_key k on k.id = w.data_key_id
                            where k.owner_user_id = ${ctx.userId} and w.device_key_id = ${ctx.deviceId}
                              and w.data_key_id in (${sql.join(
                                dataKeyIds.map((d) => sql`${d}`),
                                sql`, `,
                              )})`),
    ),
  );
}

/**
 * 청구 version 대조(D-053 T2-4 M1): 브라우저가 문서를 조립할 때 읽은 version과 지금 version이 같아야 한다.
 * 행을 잠가(FOR UPDATE, bz_crypto는 status UPDATE 권한) 같은 트랜잭션의 문서 등록·상태 전이가 끝날 때까지 청구 변경을 막는다.
 */
const VERSION_CONFLICT = '청구가 바뀌었습니다. 내용을 다시 확인한 뒤 청구서를 만들어 주세요.';
async function assertClaimVersion(tx: Tx, claimId: string, expected: number): Promise<void> {
  const c = rowsOf<{ version: number }>(
    await tx.execute(sql`select version from app.claim where id = ${claimId} and deleted_at is null for update`),
  )[0];
  if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
  if (c.version !== expected) throw new HttpError(409, 'version_conflict', VERSION_CONFLICT);
}

/** 계좌·진료 메모 읽기(2026-12-09): 민감 열람 역할은 그대로 요구하되 최근 MFA는 보지 않는다. 주민번호·청구 민감값은 permit 그대로 */
function permitWithoutMfa(req: FastifyRequest): void {
  if (!roleCan(req.tenant!.role, 'customer.sensitive.read')) throw new HttpError(403, 'forbidden', '권한이 없습니다.');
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
    app.addHook('onClose', async () => closeSensitive(deps));

    // 고객 민감 필드 쓰기(주민번호 13자리). null이면 지움, 생략하면 그대로. 진료 메모는 평문 칸(0054, 고객 모듈 PUT …/medical-note)이다.
    // 서버 경로: rrn 평문 → api 가 암호화(앞6·뒤1도 함께 맞춘다). 옛 경로: rrnEnc 봉투 + dataKey.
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
            /** 주민번호 13자리(숫자만, 하이픈 허용). 서버가 암호화한다 */
            rrn: z
              .string()
              .regex(/^\d{6}-?\d{7}$/)
              .nullable()
              .optional(),
            /** @deprecated 옛 브라우저 암호화 경로(SE-17 전환 뒤 제거) */
            dataKey: DataKeyBundle.optional(),
            /** @deprecated 옛 브라우저 암호화 경로 */
            rrnEnc: B64.nullable().optional(),
          }),
          response: {
            200: z.object({
              id: z.uuid(),
              version: z.number().int(),
              hasRrn: z.boolean(),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const b = req.body;
        const server = b.rrn !== undefined;
        if (server && (b.rrnEnc !== undefined || b.dataKey))
          throw new HttpError(400, 'mixed_encryption', '평문 항목과 암호문 항목을 함께 보낼 수 없습니다.');
        let rrn: Buffer | null | undefined;
        let rrnParts: { front6: string; back1: string } | undefined;
        const dekId = b.dataKey?.id ?? null;
        if (server) {
          const tenantId = req.tenant!.tenantId;
          if (b.rrn) {
            const d = b.rrn.replace('-', '');
            if (!deriveFromRrn(d.slice(0, 6), d.slice(6, 7)))
              throw new HttpError(
                400,
                'invalid_rrn',
                '주민등록번호 앞자리(생년월일)나 뒤 첫 자리가 올바르지 않습니다.',
              );
            rrnParts = { front6: d.slice(0, 6), back1: d.slice(6, 7) };
            rrn = await sealField(deps, tenantId, 'rrn', d);
          } else rrn = null;
        } else {
          rrn = b.rrnEnc == null ? b.rrnEnc : checkEnvelope(b.rrnEnc, 'rrn', dekId);
        }
        if (rrn === undefined) throw new HttpError(400, 'nothing_to_write', '바꿀 민감 항목이 없습니다.');
        return deps.db
          .tenant(ctxOf(req), async (tx) => {
            const cur = rowsOf<{ owner: string; version: number }>(
              await tx.execute(
                sql`select owner_user_id as owner, version from app.customer where id = ${req.params.id} and deleted_at is null`,
              ),
            )[0];
            if (!cur) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
            if (b.dataKey) await insertDataKey(tx, req, cur.owner, b.dataKey);
            const r = rowsOf<{ id: string; version: number; hasRrn: boolean }>(
              // updated_at·version은 트리거가 올린다(bz_app UPDATE 권한 밖)
              await tx.execute(sql`update app.customer set ${sql.join(
                [
                  sql`rrn_enc = ${rrn}::bytea`,
                  ...(rrnParts ? [sql`rrn_front6 = ${rrnParts.front6}, rrn_back1 = ${rrnParts.back1}`] : []),
                ],
                sql`, `,
              )}
                where id = ${req.params.id} and version = ${b.version} and deleted_at is null
                returning id, version, rrn_stored as "hasRrn"`),
            )[0];
            if (!r) {
              // 지금 version 으로 가린다(읽은 뒤 다른 수정이 커밋됐으면 409)
              const live = rowsOf<{ version: number }>(
                await tx.execute(
                  sql`select version from app.customer where id = ${req.params.id} and deleted_at is null`,
                ),
              )[0];
              if (!live) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
              throw new HttpError(
                live.version !== b.version ? 409 : 403,
                live.version !== b.version ? 'version_conflict' : 'forbidden',
                '수정할 수 없습니다.',
              );
            }
            return { id: r.id, version: r.version, hasRrn: r.hasRrn };
          })
          .catch(mapDbError);
      },
    );

    // ── 고객 계좌(app.customer_bank_account): 계좌번호·예금주도 평문(0054, 2026-12-10 사용자 결정) ──
    // 옛 행은 봉투(account_enc)만 있다(encrypted = true, number·holderName null). 키가 있는 기기가 풀어 PUT 으로 평문을 쓰면 봉투를 비운다
    const AccountOut = z.object({
      version: z.number().int().positive(),
      id: z.uuid(),
      bankName: z.string(),
      label: z.string().nullable(),
      /** 계좌번호(숫자·하이픈). 옛 암호문만 있는 계좌는 null */
      number: z.string().nullable(),
      holderName: z.string().nullable(),
      /** 아직 옛 기기 키 암호문으로만 저장된 계좌 */
      encrypted: z.boolean(),
      createdAt: z.string(),
    });
    const ACCOUNT_COLUMNS =
      sql.raw(`id, version, bank_code as "bankName", label, account_number as "number", holder_name as "holderName",
      account_encrypted as "encrypted", created_at::text as "createdAt"`);
    const AccountNumber = z
      .string()
      .trim()
      .regex(/^[\d-]{1,30}$/)
      .regex(/\d/);
    const HolderName = z.string().trim().min(1).max(30);
    app.get(
      '/customers/:id/accounts',
      {
        preHandler: pre,
        schema: {
          operationId: 'listCustomerAccounts',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          response: { 200: z.object({ items: z.array(AccountOut) }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const items = await deps.db.tenant(ctxOf(req), async (tx) =>
          rowsOf<z.infer<typeof AccountOut>>(
            await tx.execute(sql`select ${ACCOUNT_COLUMNS}
                                   from app.customer_bank_account where customer_id = ${req.params.id} and deleted_at is null
                                  order by created_at`),
          ),
        );
        return { items };
      },
    );
    app.post(
      '/customers/:id/accounts',
      {
        preHandler: pre,
        schema: {
          operationId: 'addCustomerAccount',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            bankName: z.string().trim().min(1).max(20),
            label: z.string().trim().max(30).nullable().default(null),
            number: AccountNumber,
            holderName: HolderName,
          }),
          response: { 201: AccountOut },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        const b = req.body;
        const row = await deps.db
          .tenant(ctxOf(req), async (tx) => {
            const cur = rowsOf<{ id: string }>(
              await tx.execute(sql`select id from app.customer where id = ${req.params.id} and deleted_at is null`),
            )[0];
            if (!cur) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
            const id = randomUUID();
            await tx.execute(sql`insert into app.customer_bank_account (id, tenant_id, customer_id, bank_code, account_number, holder_name, label)
                                  values (${id}, ${req.tenant!.tenantId}, ${req.params.id}, ${b.bankName}, ${b.number}, ${b.holderName}, ${b.label})`);
            return rowsOf<z.infer<typeof AccountOut>>(
              await tx.execute(sql`select ${ACCOUNT_COLUMNS} from app.customer_bank_account where id = ${id}`),
            )[0]!;
          })
          .catch(mapDbError);
        return reply.code(201).send(row);
      },
    );
    // 계좌번호·예금주 평문 쓰기. 옛 암호문은 같은 UPDATE 로 비운다(브라우저가 풀어 옮길 때도 이 경로)
    app.put(
      '/customers/:id/accounts/:accountId',
      {
        preHandler: pre,
        schema: {
          operationId: 'updateCustomerAccount',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid(), accountId: z.uuid() }),
          body: z.object({ version: z.number().int().positive(), number: AccountNumber, holderName: HolderName }),
          response: { 200: AccountOut },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const row = await deps.db
          .tenant(ctxOf(req), async (tx) => {
            const ids = rowsOf<{ id: string }>(
              await tx.execute(sql`update app.customer_bank_account
                                      set account_number = ${req.body.number}, holder_name = ${req.body.holderName}, account_enc = null
                                    where id = ${req.params.accountId} and customer_id = ${req.params.id} and deleted_at is null and version = ${req.body.version}
              returning id`),
            );
            if (!ids[0]) {
              const current = rowsOf<{ version: number }>(
                await tx.execute(sql`select version from app.customer_bank_account
              where id = ${req.params.accountId} and customer_id = ${req.params.id} and deleted_at is null`),
              )[0];
              if (!current) throw new HttpError(404, 'not_found', '계좌를 찾을 수 없습니다.');
              if (current.version !== req.body.version)
                throw new HttpError(
                  409,
                  'version_conflict',
                  '계좌가 변경되었습니다. 최신 내용을 확인한 뒤 다시 수정해 주세요.',
                );
              throw new HttpError(403, 'forbidden', '계좌를 수정할 수 없습니다.');
            }
            return rowsOf<z.infer<typeof AccountOut>>(
              await tx.execute(sql`select ${ACCOUNT_COLUMNS} from app.customer_bank_account where id = ${ids[0].id}`),
            )[0]!;
          })
          .catch(mapDbError);
        return row;
      },
    );
    app.delete(
      '/customers/:id/accounts/:accountId',
      {
        preHandler: pre,
        schema: {
          operationId: 'deleteCustomerAccount',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid(), accountId: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        const n = await deps.db
          .tenant(ctxOf(req), async (tx) =>
            rowsOf<{ id: string }>(
              await tx.execute(sql`update app.customer_bank_account set deleted_at = now()
                                     where id = ${req.params.accountId} and customer_id = ${req.params.id} and deleted_at is null returning id`),
            ),
          )
          .catch(mapDbError);
        if (!n.length) throw new HttpError(404, 'not_found', '계좌를 찾을 수 없습니다.');
        return reply.code(204).send(null);
      },
    );
    // (옛 경로) 계좌 암호문 읽기: 평문으로 옮기기 전 계좌만. 이 세션 기기 앞 래핑본과 함께 준다
    app.get(
      '/customers/:id/accounts/:accountId/sensitive',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCustomerAccountSensitive',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid(), accountId: z.uuid() }),
          response: {
            200: z.object({
              accountEnc: z.string(),
              wraps: z.array(
                z.object({ dataKeyId: z.uuid(), alg: z.string(), enc: z.string(), wrappedDek: z.string() }),
              ),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        // 계좌는 재인증 없이(2026-12-09 사용자 결정: 고객 상세에서 일반 칸처럼). 역할·이 세션 기기·감사는 그대로
        permitWithoutMfa(req);
        const out = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const r = rowsOf<{ enc: Uint8Array }>(
            await tx.execute(sql`select account_enc as enc from app.customer_bank_account
                                   where id = ${req.params.accountId} and customer_id = ${req.params.id} and deleted_at is null
                                     and account_enc is not null`),
          )[0];
          if (!r) throw new HttpError(404, 'not_found', '암호화된 계좌를 찾을 수 없습니다.');
          const wraps = rowsOf<{ dataKeyId: string; alg: string; enc: Uint8Array; wrappedDek: Uint8Array }>(
            await tx.execute(sql`select data_key_id as "dataKeyId", alg, enc, wrapped_dek as "wrappedDek" from app.data_key_wrap
                                   where data_key_id = ${readEnvelopeHeader(r.enc).dekId}`),
          );
          await audit(tx, req, {
            action: 'sensitive_fetch',
            tenantId: req.tenant!.tenantId,
            actorId: a.sub,
            entityType: 'customer',
            entityId: req.params.id,
          });
          return { r, wraps };
        });
        void reply.header('cache-control', 'no-store');
        return {
          accountEnc: b64url(out.r.enc),
          wraps: out.wraps.map((w) => ({
            dataKeyId: w.dataKeyId,
            alg: w.alg,
            enc: b64url(w.enc),
            wrappedDek: b64url(w.wrappedDek),
          })),
        };
      },
    );

    // 고객 주민번호 보기(서버 경로): 기본 마스킹(앞6-뒤1******). view=full 은 K7 게이트 + 감사 뒤 전체값. 진료 메모는 평문 칸(0054)이라 여기 없다
    app.get(
      '/customers/:id/sensitive-view',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCustomerSensitiveView',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          querystring: z.object({ view: z.enum(['masked', 'full']).default('masked') }),
          response: {
            200: z.object({
              view: z.enum(['masked', 'full']),
              rrn: z.string().nullable(),
            }),
          },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.read', now());
        void reply.header('cache-control', 'no-store');
        const c = await deps.db.tenant(ctxOf(req), async (tx) =>
          rowsOf<{ owner: string; front6: string | null; back1: string | null }>(
            await tx.execute(sql`select owner_user_id as owner, rrn_front6 as front6, rrn_back1 as back1
                                   from app.customer where id = ${req.params.id} and deleted_at is null`),
          ),
        );
        if (!c[0]) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
        if (req.query.view === 'masked')
          return {
            view: 'masked' as const,
            rrn: c[0].front6 ? maskRrn(c[0].front6, c[0].back1) : null,
          };
        await assertFullView(deps, req, c[0].owner);
        const a = req.auth!;
        const enc = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev! }, async (tx) => {
          const r = rowsOf<{ rrn: Uint8Array | null }>(
            await tx.execute(
              sql`select rrn_enc as rrn from app.customer where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          if (!r) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
          await auditFullView(tx, req, 'customer', req.params.id, ['rrn']);
          return r;
        });
        const tenantId = req.tenant!.tenantId;
        return {
          view: 'full' as const,
          rrn: enc.rrn ? await openField(deps, tenantId, 'rrn', enc.rrn) : null,
        };
      },
    );

    // 청구 민감 템플릿 값 보기(서버 경로): 기본 마스킹, view=full 은 K7 게이트 + 감사. 암호문은 소유 설계사 본인 것만 읽힌다
    // (bz_crypto owner_only_crypto) — 다른 사람(assistant·admin)의 마스킹 보기는 values=null. valuesSha256 = 지금 암호문의 sha256
    // (서명 commitment 와 대조용, 0023)
    app.get(
      '/claims/:id/sensitive-view',
      {
        preHandler: pre,
        schema: {
          operationId: 'getClaimSensitiveView',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          querystring: z.object({ view: z.enum(['masked', 'full']).default('masked') }),
          response: {
            200: z.object({
              view: z.enum(['masked', 'full']),
              values: z.record(z.string(), z.unknown()).nullable(),
              valuesSha256: z.string().nullable(),
            }),
          },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.read', now());
        void reply.header('cache-control', 'no-store');
        const a = req.auth!;
        const owner = await deps.db.tenant(ctxOf(req), async (tx) =>
          rowsOf<{ owner: string }>(
            await tx.execute(
              sql`select owner_user_id as owner from app.claim where id = ${req.params.id} and deleted_at is null`,
            ),
          ),
        );
        if (!owner[0]) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
        const full = req.query.view === 'full';
        if (full) await assertFullView(deps, req, owner[0].owner);
        else if (owner[0].owner !== a.sub) return { view: 'masked' as const, values: null, valuesSha256: null };
        // 마스킹 보기는 기기 없는 세션도 쓴다: bz_crypto 컨텍스트 기기 자리는 요청자 id 로 채운다(래핑본은 읽지 않는다)
        const v = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev ?? a.sub }, async (tx) => {
          const r = rowsOf<{ v: Uint8Array | null }>(
            await tx.execute(
              sql`select values_enc as v from app.claim where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          if (full && r) await auditFullView(tx, req, 'claim', req.params.id, ['claim_values']);
          return r?.v ?? null;
        });
        if (!v) return { view: req.query.view, values: null, valuesSha256: null };
        const plain = JSON.parse(await openField(deps, req.tenant!.tenantId, 'claim_values', v)) as Record<
          string,
          unknown
        >;
        return {
          view: req.query.view,
          values: full ? plain : Object.fromEntries(Object.entries(plain).map(([k, x]) => [k, maskValue(x)])),
          valuesSha256: createHash('sha256').update(v).digest('hex'),
        };
      },
    );

    // (옛 경로) 고객 민감 필드 읽기: 이 세션 기기 앞 래핑본과 암호문. 브라우저가 기기 개인키로 풀어 복호화한다.
    // medicalNoteEnc 는 평문 칸(0054)으로 옮기기 전 옛 진료 메모다. 브라우저가 풀어 PUT …/medical-note 로 옮긴다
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
      async (req, reply) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        // 진료 메모는 재인증 없이(2026-12-09 사용자 결정). 주민번호는 로그인 때 2단계 인증을 했으면 싣는다(없으면 rrnEnc null).
        // 청구서 PDF 만들 때마다 다시 묻지 않기로 했다(2026-12-15 사용자 결정). 암호문은 등록 기기 키로만 풀린다
        const withRrn = hasSessionMfa(a);
        permitWithoutMfa(req);
        const out = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const row = rowsOf<{ rrn: Uint8Array | null; med: Uint8Array | null }>(
            await tx.execute(
              sql`select rrn_enc as rrn, medical_note_enc as med from app.customer where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          const c = row && { rrn: withRrn ? row.rrn : null, med: row.med };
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
        void reply.header('cache-control', 'no-store');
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

    // 청구 민감 템플릿 값 읽기(D-053 T2-1): 암호문과 이 세션 기기 앞 래핑본만. 브라우저가 풀어 위자드에 채운다(평문은 서버에 없다).
    app.get(
      '/claims/:id/sensitive-values',
      {
        preHandler: pre,
        schema: {
          operationId: 'getClaimSensitiveValues',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          response: {
            200: z.object({
              valuesEnc: z.string().nullable(),
              wraps: z.array(
                z.object({ dataKeyId: z.uuid(), alg: z.string(), enc: z.string(), wrappedDek: z.string() }),
              ),
              // 살아 있는 서명의 commitment(= 서명 시점 values_enc 암호문 sha256 hex, 값이 없었으면 null, 0023).
              // 브라우저가 받은 valuesEnc의 해시와 대조해 문서 commitment_verified를 정한다(D-053 T2-4, 비대면 청구 문서는 일치 필수 0008)
              signatures: z.array(z.object({ id: z.uuid(), commitmentSha256: z.string().nullable() })),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        permit(req, 'claim.read', now());
        // 청구서 PDF 만들기가 읽는다: 로그인 때 2단계 인증이면 된다(2026-12-15 사용자 결정)
        if (!hasSessionMfa(a)) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        const out = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const c = rowsOf<{ v: Uint8Array | null }>(
            await tx.execute(
              sql`select values_enc as v from app.claim where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          const wraps = c.v
            ? rowsOf<{ dataKeyId: string; alg: string; enc: Uint8Array; wrappedDek: Uint8Array }>(
                await tx.execute(sql`select data_key_id as "dataKeyId", alg, enc, wrapped_dek as "wrappedDek" from app.data_key_wrap
                                      where data_key_id = ${readEnvelopeHeader(c.v).dekId}`),
              )
            : [];
          const sigs = rowsOf<{ id: string; commitment: Uint8Array | null }>(
            await tx.execute(sql`select id, commitment_sha256 as commitment from app.signature
                                  where claim_id = ${req.params.id} and invalidated_at is null order by signed_at, id`),
          );
          await audit(tx, req, {
            action: 'sensitive_fetch',
            tenantId: req.tenant!.tenantId,
            actorId: a.sub,
            entityType: 'claim',
            entityId: req.params.id,
          });
          return { v: c.v, wraps, sigs };
        });
        void reply.header('cache-control', 'no-store');
        return {
          valuesEnc: out.v ? b64url(out.v) : null,
          wraps: out.wraps.map((w) => ({
            dataKeyId: w.dataKeyId,
            alg: w.alg,
            enc: b64url(w.enc),
            wrappedDek: b64url(w.wrappedDek),
          })),
          signatures: out.sigs.map((x) => ({
            id: x.id,
            commitmentSha256: x.commitment ? Buffer.from(x.commitment).toString('hex') : null,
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
      async (req, reply) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        const w = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const r = rowsOf<{
            dataKeyId: string;
            alg: string;
            enc: Uint8Array;
            wrappedDek: Uint8Array;
            purpose: string;
          }>(
            await tx.execute(sql`select w.data_key_id as "dataKeyId", w.alg, w.enc, w.wrapped_dek as "wrappedDek", f.purpose::text as purpose
                                   from app.file_object f join app.data_key_wrap w on w.data_key_id = f.data_key_id
                                  where f.id = ${req.params.id} and f.deleted_at is null`),
          )[0];
          // 고객 링크 제출본·판정(2026-12-11)과 청구서 PDF 재료(서명 이미지·청구 첨부, 2026-12-15)는 로그인 때 2단계 인증을 했으면 된다.
          // 그 밖의 파일(증권·만든 청구서 등)은 그대로 최근 5분 MFA
          const sessionMfa = r && SESSION_MFA_FILE_PURPOSES.has(r.purpose) && hasSessionMfa(a);
          if (!sessionMfa && !isMfaFresh(a.mfa_at, now()))
            throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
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
        void reply.header('cache-control', 'no-store');
        return { dataKeyId: w.dataKeyId, alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) };
      },
    );

    // ───────── 서명 획 읽기(대면 서명 증빙): 기기 + 최근 MFA, 소유 planner 본인(bz_crypto), 이 기기 앞 래핑본만 ─────────
    app.get(
      '/claims/:id/signatures/:signatureId/stroke',
      {
        preHandler: pre,
        schema: {
          operationId: 'getSignatureStroke',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid(), signatureId: z.uuid() }),
          response: {
            200: z.object({
              strokeEnc: z.string(),
              dataKeyId: z.uuid(),
              alg: z.string(),
              enc: z.string(),
              wrappedDek: z.string(),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        if (!isMfaFresh(a.mfa_at, now())) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        const r = await deps.db.crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
          const row = rowsOf<{
            stroke: Uint8Array;
            dataKeyId: string;
            alg: string;
            enc: Uint8Array;
            wrappedDek: Uint8Array;
          }>(
            await tx.execute(sql`select s.stroke_enc as stroke, w.data_key_id as "dataKeyId", w.alg, w.enc, w.wrapped_dek as "wrappedDek"
                                   from app.signature s join app.data_key_wrap w on w.data_key_id = app.enc_dek_id(s.stroke_enc)
                                  where s.id = ${req.params.signatureId} and s.claim_id = ${req.params.id} and s.stroke_enc is not null`),
          )[0];
          if (row)
            await audit(tx, req, {
              action: 'sensitive_fetch',
              tenantId: req.tenant!.tenantId,
              actorId: a.sub,
              entityType: 'signature',
              entityId: req.params.signatureId,
            });
          return row;
        });
        if (!r) throw new HttpError(404, 'not_found', '이 기기로 열 수 있는 서명 획이 없습니다.');
        void reply.header('cache-control', 'no-store');
        return {
          strokeEnc: b64url(r.stroke),
          dataKeyId: r.dataKeyId,
          alg: r.alg,
          enc: b64url(r.enc),
          wrappedDek: b64url(r.wrappedDek),
        };
      },
    );

    // ───────── 청구 문서(TASK-072 저장 쪽, D-024: 브라우저가 복호화한 값으로 PDF를 만들어 새 DEK로 암호화) ─────────
    // 1) DEK·래핑본(bz_app) 2) 파일 행·문서 행(bz_crypto, 소유 planner 본인·최근 MFA·기기) → 본문은 PUT /v1/files/:id/content
    // 3) document-ready: 모든 문서 본문이 올라왔는지 확인하고 청구·대상 상태를 document_ready로(bz_crypto 전용 전이, DB가 문서 완비 확인)
    app.post(
      '/claims/:id/documents',
      {
        preHandler: pre,
        schema: {
          operationId: 'registerClaimDocuments',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            dataKey: DataKeyBundle,
            documents: z
              .array(
                z.object({
                  targetSeq: z.number().int().min(1).max(3),
                  kind: z.enum(['fax_bundle', 'claim_form', 'consent', 'delegation']),
                  cipherBytes: z
                    .number()
                    .int()
                    .min(49)
                    .max(20 * 1024 * 1024),
                  sizeBytes: z
                    .number()
                    .int()
                    .min(1)
                    .max(20 * 1024 * 1024),
                  sha256Cipher: z.string().regex(/^[0-9a-f]{64}$/),
                  pdfSha256: z.string().regex(/^[0-9a-f]{64}$/),
                  pageCount: z.number().int().min(1).max(200),
                  commitmentVerified: z.boolean().optional(),
                }),
              )
              .min(1)
              .max(12),
            // 조립 때 읽은 청구 version(D-053 T2-4 M1). 있으면 지금 version과 같아야 한다(다르면 409 version_conflict — 내용이 바뀐 청구로 만든 문서 거부)
            expectedVersion: z.number().int().positive().optional(),
          }),
          response: {
            201: z.object({
              items: z.array(
                z.object({
                  documentId: z.uuid(),
                  fileId: z.uuid(),
                  targetSeq: z.number().int(),
                  uploadPath: z.string(),
                }),
              ),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        permit(req, 'claim.write', now());
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        // 청구서 PDF 등록: 로그인 때 2단계 인증이면 된다(2026-12-15 사용자 결정)
        if (!hasSessionMfa(a)) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        // 1) 청구·대상 확인(R03e, B-1: 실패하면 DEK를 넣지 않는다. 2)의 crypto와 같은 범위 — 요청자 소유 청구만) → DEK
        //    (문서 소유자 = 청구 소유 planner = 요청자 본인 — 문서 행 정책이 강제). 청구 상태 규칙(409 rule_violation)은 2)의 문서 행 트리거가 검사한다.
        let reused = false;
        await deps.db
          .tenant(ctxOf(req), async (tx) => {
            const rows = rowsOf<{ seq: number; version: number; status: string }>(
              await tx.execute(sql`select t.seq, c.version, c.status::text as status from app.claim_target t join app.claim c on c.id = t.claim_id
                                    where t.claim_id = ${req.params.id} and c.deleted_at is null and c.owner_user_id = ${a.sub}`),
            );
            const seqs = rows.map((x) => x.seq);
            if (!seqs.length) throw new HttpError(404, 'not_found', '청구(또는 대상 보험사)를 찾을 수 없습니다.');
            // 서명된 청구가 아니면 DEK 를 넣기 전에 거부한다(2)의 문서 트리거가 거부할 요청이 파일 없는 키를 남기지 않게)
            if (rows[0]!.status !== 'signed')
              throw new HttpError(409, 'rule_violation', '청구·문서 규칙에 맞지 않습니다(서명 전 문서 등록 등).');
            // version이 다르면 DEK를 넣기 전에 거부한다(2)에서 잠근 뒤 한 번 더 대조)
            if (req.body.expectedVersion !== undefined && rows[0]!.version !== req.body.expectedVersion)
              throw new HttpError(409, 'version_conflict', VERSION_CONFLICT);
            for (const d of req.body.documents)
              if (!seqs.includes(d.targetSeq))
                throw new HttpError(400, 'bad_target', `대상 ${d.targetSeq}번이 없습니다.`);
            await requireSignatures(tx, req.params.id, new Date(now()).toISOString());
            // 재시도: 앞선 요청이 DEK 만 넣고 2)에서 실패했으면(청구 version 이 바뀌는 등) 아직 어떤 파일도 쓰지 않은 그 DEK 를 다시 쓴다.
            // 그대로 넣으면 같은 봉투 묶음의 재시도가 DEK 중복으로 영영 실패한다
            const orphan = rowsOf(
              await tx.execute(sql`select 1 from app.data_key k where k.id = ${req.body.dataKey.id} and k.owner_user_id = ${a.sub}
                                     and not exists (select 1 from app.file_object f where f.data_key_id = k.id)`),
            ).length;
            if (!orphan) await insertDataKey(tx, req, a.sub, req.body.dataKey);
            else {
              // 같은 묶음의 재시도인지 확인한다(다른 용도의 키·다른 묶음이면 그 DEK 로 문서를 쓰지 않는다). 세대는 여기서,
              // 래핑은 bz_app 이 읽을 수 없어 2)에서 이 기기 래핑본으로 대조한다
              reused = true;
              const g = rowsOf<{ generation: number }>(
                await tx.execute(sql`select generation from app.data_key where id = ${req.body.dataKey.id}`),
              )[0];
              if (g?.generation !== req.body.dataKey.generation) throw dataKeyConflict();
            }
          })
          .catch(mapDbError);
        // 2) 파일·문서 행
        const items = await deps.db
          .crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
            if (reused) {
              const mine = req.body.dataKey.wraps.find((w) => w.deviceKeyId.toLowerCase() === a.dev!.toLowerCase());
              const stored = rowsOf<{ enc: Uint8Array; wrapped_dek: Uint8Array }>(
                await tx.execute(sql`select enc, wrapped_dek from app.data_key_wrap
                                       where data_key_id = ${req.body.dataKey.id} and device_key_id = ${a.dev}`),
              )[0];
              const same = (x: Uint8Array, y: Uint8Array) => Buffer.from(x).equals(Buffer.from(y));
              if (
                !mine ||
                !stored ||
                !same(fromB64url(mine.enc), stored.enc) ||
                !same(fromB64url(mine.wrappedDek), stored.wrapped_dek)
              )
                throw dataKeyConflict();
            }
            // 청구를 잠가 document-ready 의 본문 확인과 겹치지 않게 한다(확인하는 사이 새 문서가 끼어들면 본문 없는 문서로 준비 완료가 된다)
            if (req.body.expectedVersion !== undefined)
              await assertClaimVersion(tx, req.params.id, req.body.expectedVersion);
            else await tx.execute(sql`select 1 from app.claim where id = ${req.params.id} for update`);
            // 청구 잠금 뒤 다시 본다: 같은 키로 겹친 다른 요청이 먼저 파일을 썼으면 이 요청은 재시도가 아니다
            if (
              reused &&
              rowsOf(
                await tx.execute(sql`select 1 from app.file_object where data_key_id = ${req.body.dataKey.id} limit 1`),
              ).length
            )
              throw dataKeyConflict();
            const targets = rowsOf<{ id: string; seq: number }>(
              await tx.execute(sql`select t.id, t.seq from app.claim_target t join app.claim c on c.id = t.claim_id
                                    where t.claim_id = ${req.params.id} and c.deleted_at is null`),
            );
            if (!targets.length) throw new HttpError(404, 'not_found', '청구(또는 대상 보험사)를 찾을 수 없습니다.');
            const out = [];
            for (const d of req.body.documents) {
              const target = targets.find((x) => x.seq === d.targetSeq);
              if (!target) throw new HttpError(400, 'bad_target', `대상 ${d.targetSeq}번이 없습니다.`);
              const fileId = randomUUID();
              await tx.execute(sql`insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes,
                  data_key_id, sha256_cipher, page_count)
                values (${fileId}, ${req.tenant!.tenantId}, ${a.sub}, 'claim_document', ${`t/${req.tenant!.tenantId}/${randomUUID()}`}, 'application/pdf',
                  ${d.sizeBytes}, ${d.cipherBytes}, ${req.body.dataKey.id}, ${Buffer.from(d.sha256Cipher, 'hex')}::bytea, ${Math.min(d.pageCount, 32767)})`);
              const doc = rowsOf<{ id: string }>(
                await tx.execute(sql`insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, commitment_verified, generated_by_user_id)
                  values (${req.tenant!.tenantId}, ${target.id}, ${d.kind}, ${fileId}, ${d.pageCount}, ${Buffer.from(d.pdfSha256, 'hex')}::bytea,
                    ${d.commitmentVerified ?? null}, ${a.sub}) returning id`),
              )[0]!;
              out.push({
                documentId: doc.id,
                fileId,
                targetSeq: d.targetSeq,
                uploadPath: `/v1/files/${fileId}/content`,
              });
            }
            await audit(tx, req, {
              action: 'doc_upload',
              tenantId: req.tenant!.tenantId,
              actorId: a.sub,
              entityType: 'claim',
              entityId: req.params.id,
            });
            return out;
          })
          .catch(mapDbError);
        return reply.status(201).send({ items });
      },
    );

    app.post(
      '/claims/:id/document-ready',
      {
        preHandler: pre,
        schema: {
          operationId: 'claimDocumentReady',
          tags: ['sensitive'],
          params: z.object({ id: z.uuid() }),
          // 본문 생략 가능(기존 호출 호환). expectedVersion이 있으면 지금 청구 version과 같아야 한다(D-053 T2-4 M1)
          body: z.object({ expectedVersion: z.number().int().positive().optional() }).nullish(),
          response: { 200: z.object({ status: z.string() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        permit(req, 'claim.write', now());
        if (!a.dev) throw new HttpError(403, 'device_required', '이 기기의 키를 먼저 등록하거나 선택해 주세요.');
        // 청구서 PDF 만들기의 마지막 단계: 로그인 때 2단계 인증이면 된다(2026-12-15 사용자 결정)
        if (!hasSessionMfa(a)) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        return deps.db
          .crypto({ ...ctxOf(req), deviceId: a.dev }, async (tx) => {
            // 청구를 먼저 잠근다: 문서 등록도 같은 잠금을 잡으므로 본문을 확인하는 동안 문서가 바뀌지 않는다
            if (req.body?.expectedVersion !== undefined)
              await assertClaimVersion(tx, req.params.id, req.body.expectedVersion);
            else await tx.execute(sql`select 1 from app.claim where id = ${req.params.id} for update`);
            const keys = rowsOf<{ key: string }>(
              await tx.execute(sql`select f.storage_key as key from app.claim_document d join app.claim_target t on t.id = d.claim_target_id
                                     join app.file_object f on f.id = d.file_id
                                    where t.claim_id = ${req.params.id} and d.superseded_by is null and d.invalidated_at is null`),
            );
            for (const k of keys)
              if (!(await deps.objectStore.exists(k.key)))
                throw new HttpError(409, 'documents_not_uploaded', '아직 올리지 않은 문서 본문이 있습니다.');
            await tx.execute(
              sql`update app.claim_target set status = 'document_ready' where claim_id = ${req.params.id} and status = 'pending'`,
            );
            const r = rowsOf<{ status: string }>(
              await tx.execute(
                sql`update app.claim set status = 'document_ready' where id = ${req.params.id} returning status::text as status`,
              ),
            )[0];
            if (!r) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
            return r;
          })
          .catch((e: unknown) => {
            const c = (e as { cause?: { code?: string; message?: string } }).cause;
            if (c?.code === 'P0001' && c.message?.includes('fax_bundle'))
              throw new HttpError(409, 'documents_missing', '모든 보험사에 전송 묶음 문서가 있어야 합니다.');
            if (c?.code === 'P0001' && c.message?.includes('illegal claim transition'))
              throw new HttpError(
                409,
                'illegal_transition',
                '서명이 끝난(signed) 청구만 문서 준비로 바꿀 수 있습니다.',
              );
            return mapDbError(e);
          });
      },
    );
  };
}
