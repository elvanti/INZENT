// 두 번째 기기부터의 등록·승인·재래핑·폐기(D-053 T1-1, FN-056, N29 A). DB 0017 함수를 감싼다 — 순서·상한·원자성은 DB가 강제한다.
// - 새 기기(B): pending 등록 + 6자리 코드. 코드는 응답에만 싣고 DB에는 HMAC만 넣는다(아래 codeHash)
// - 기존 기기(A): step-up(최근 MFA) → 코드 대조 → 공개키 지문 확인 → 자기 래핑본 페이지를 받아 브라우저에서 B 공개키로 재래핑 → 업로드 → 활성화
//   승인 기기 = access 토큰의 dev 클레임(M1). 요청 본문의 기기 인자는 받지 않는다(zod가 모르는 키를 버린다)
//   dev는 본인 active 기기 id만 맞으면 /devices/:id/use로 아무 세션에나 붙으므로 소지 증명이 아니다 → 코드 대조 응답에 승인 기기 공개키로
//   봉인한 challenge를 싣고, 지문 확인(confirm, 재래핑 진입 관문)에서 기기가 개인키로 연 값을 대조한다(반박 검토 H1, 아래 approverChallenge)
//   confirm 뒤 단계(재래핑 조회·제출·활성화)도 같은 c를 헤더로 다시 받는다(T1-4 M2: /use로 dev만 얻은 세션의 선점 차단). c는 결정적이라
//   재개용 재봉인 GET(/devices/enrollments/:id/challenge)이 상태 없이 같은 값을 다시 봉인한다
//   승인 기기가 열 수 없는 DEK(N1)는 같은 게이트의 건너뛰기(rewrap/skip)로 '복구 불가' 표식 + 재입력 표시 후 활성화한다(T1-4 M3, D-055, 0025).
//   다른 active 기기에 그 DEK 래핑본이 있으면 그 기기가 같은 등록에서 증인(witness)으로 "나도 열 수 없다"고 알려야 건너뛸 수 있다(표식은 그 등록에서만 유효).
//   증인이 열 수 있는 키는 증인이 사람의 새 기기 지문 대조 뒤 새 기기 공개키로 재래핑해 낸다(D053-M3a, 0026 — 교차 쓰레기 래핑본 교착 해소)
// - 폐기: 래핑본 삭제·세션 폐기·열린 등록 취소는 DB 트리거. 모든 폐기는 최근 MFA(T1-4 L2), 마지막 active 기기는 거부(분실 선언 경로).
//   active 기기 폐기는 남는 다른 active 기기(세션 dev)의 소지 증명 + 세션 생존 확인이 필요하다(T1-4 H1, 아래 revokeChallenge)
// - 알림 메일(커밋 뒤, 개인정보 없음): 새 기기 활성화(T1-4 M1)·active 기기 폐기(T1-4 H1)
import { createHash, createHmac, randomInt, randomUUID } from 'node:crypto';
import { createDataKey, disposeDataKey, encryptField, wrapDek } from '@bozone/crypto-core';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { TenantRole } from '@bozone/shared';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url, safeEqual } from '../../auth/crypto.js';
import { audit } from '../../audit.js';
import { rowsOf, type Tx } from '../../db.js';
import { B64, mapKeyError } from '../../keys.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { isMfaFresh } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter, RATE_RULES } from '../../rate-limit.js';
import { ownDeviceWraps } from '../sensitive';
import { assertP256, DEVICE_ALG } from './routes.js';

/**
 * 등록 코드 해시 = HMAC-SHA256(페퍼, 라벨 ‖ user_id ‖ 새 기기 공개키 sha256 ‖ code). DB가 유출돼도 페퍼 없이는 6자리를 역산할 수 없다(L9).
 * enrollment_id는 0017 `device_enroll_request`가 안에서 만들어 해시 계산 시점에 알 수 없으므로, 등록마다 다른 새 기기 공개키 지문으로 묶는다.
 */
export function enrollCodeHash(pepper: Uint8Array, userId: string, publicKeySha256: Uint8Array, code: string): Buffer {
  return createHmac('sha256', pepper)
    .update('bozone/device-enroll-code/v1\0')
    .update(`${userId}\0`)
    .update(publicKeySha256)
    .update(`\0${code}`)
    .digest();
}

/** 승인 기기 소지 증명 봉투의 필드 유형 id(ENC_FIELD_TYPE_IDS 밖). 봉투·래핑 문맥의 tenantId 자리에는 enrollment_id를 쓴다 */
export const APPROVER_CHALLENGE_FIELD_TYPE = 255;

/**
 * 승인 기기 소지 증명 값 c = HMAC-SHA256(페퍼, 라벨 ‖ enrollment_id ‖ 승인 기기 id ‖ code_verified_at(UTC, µs)).
 * 서버는 저장하지 않고 confirm 때 다시 계산해 대조한다(평문은 DB·로그·감사에 없다). 코드 대조 성공 시각에 묶여 등록마다 다르다.
 */
export function approverChallenge(
  pepper: Uint8Array,
  enrollmentId: string,
  approverId: string,
  codeVerifiedAt: string,
): Buffer {
  return createHmac('sha256', pepper)
    .update('bozone/device-approve-pop/v1\0')
    .update(`${enrollmentId}\0${approverId}\0${codeVerifiedAt}`)
    .digest();
}

/**
 * 증인 소지 증명 값 c = HMAC-SHA256(페퍼, 라벨 ‖ enrollment_id ‖ 증인 기기 id ‖ code_verified_at). 승인 c와 라벨이 달라 서로 대신할 수 없다.
 * 봉인 문맥은 scope = enrollment_id, 필드 유형 253(WITNESS_CHALLENGE_FIELD_TYPE) — 승인 challenge(255)와 문맥도 분리하고(재검토 I1)
 * 증인 기기 공개키로만 열린다(D-055 L2)
 */
export function witnessChallenge(
  pepper: Uint8Array,
  enrollmentId: string,
  deviceId: string,
  codeVerifiedAt: string,
): Buffer {
  return createHmac('sha256', pepper)
    .update('bozone/device-witness-pop/v1\0')
    .update(`${enrollmentId}\0${deviceId}\0${codeVerifiedAt}`)
    .digest();
}

/** 폐기 소지 증명 봉투의 필드 유형 id(승인 challenge 255와 다르고 ENC_FIELD_TYPE_IDS 밖). 봉투·래핑 문맥의 tenantId 자리에는 폐기 대상 기기 id */
export const REVOKE_CHALLENGE_FIELD_TYPE = 254;
/** 증인 소지 증명 봉투의 필드 유형 id(승인 255·폐기 254와 다르고 ENC_FIELD_TYPE_IDS 밖). 문맥의 tenantId 자리에는 enrollment_id(D-055 L2, 재검토 I1) */
export const WITNESS_CHALLENGE_FIELD_TYPE = 253;
/** 폐기 challenge 유효 시간(발급 시각 기준) */
export const REVOKE_PROOF_TTL_MS = 5 * 60_000;

/**
 * 폐기 소지 증명 값 c = HMAC-SHA256(페퍼, 라벨 ‖ user ‖ 세션 sid ‖ 대상 기기 ‖ 증명 기기(dev) ‖ 발급 시각 ms).
 * 상태를 저장하지 않는다: 폐기 요청의 issuedAt으로 다시 계산해 대조한다. 세션·대상·기기에 묶여 다른 세션·대상에 재사용할 수 없다(T1-4 H1).
 */
export function revokeChallenge(
  pepper: Uint8Array,
  p: { userId: string; sid: string; targetId: string; deviceId: string; issuedAt: number },
): Buffer {
  return createHmac('sha256', pepper)
    .update('bozone/device-revoke-pop/v1\0')
    .update(`${p.userId}\0${p.sid}\0${p.targetId}\0${p.deviceId}\0${p.issuedAt}`)
    .digest();
}

// code_verified_at을 세션 시간대·DateStyle과 무관한 고정 문자열로
const VERIFIED_AT = sql.raw(`to_char(e.code_verified_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`);

/** 알림 메일 본문(개인정보 없음: 이메일·이름·기기 이름·id·IP를 넣지 않는다) */
export const DEVICE_MAILS = {
  activated: {
    subject: '[보존] 새 기기가 추가되었습니다',
    text:
      '계정에 새 기기가 추가되어 이제 그 기기에서도 고객 민감정보를 열 수 있습니다.\n' +
      '본인이 한 것이 아니라면 바로 [보안 > 내 기기]에서 모르는 기기를 폐기하고 비밀번호를 바꿔 주세요.',
  },
  revoked: {
    subject: '[보존] 기기가 폐기되었습니다',
    text:
      '계정에서 사용 중이던 기기 1대가 폐기되었습니다. 그 기기로는 더 이상 고객 민감정보를 열 수 없습니다.\n' +
      '본인이 한 것이 아니라면 바로 비밀번호를 바꾸고 [보안 > 내 기기]에서 남은 기기를 확인해 주세요.',
  },
} as const;

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};

/** 0017 함수의 거부(P0001 등)를 도메인 오류로. 모르는 P0001도 5xx가 아니라 409 enroll_state */
function mapEnrollError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pg(e);
  const m = c.message ?? '';
  if (c.code === 'P0001') {
    if (m.includes('device limit'))
      throw new HttpError(409, 'device_limit', '기기는 3대까지 쓸 수 있습니다. 쓰지 않는 기기를 먼저 폐기해 주세요.');
    if (m.includes('no active key generation') || m.includes('key generation is not active'))
      throw new HttpError(
        409,
        'no_active_keys',
        '첫 기기를 먼저 등록해야 하며, 분실 선언 유예 중에는 기기를 추가할 수 없습니다.',
      );
    if (m.includes('unsupported public key'))
      throw new HttpError(400, 'bad_public_key', '공개키 형식이 올바르지 않습니다.');
    if (m.includes('enrollment not found')) throw new HttpError(404, 'not_found', '기기 등록 요청을 찾을 수 없습니다.');
    if (m.includes('older than 10 minutes'))
      throw new HttpError(410, 'enroll_expired', '등록 요청이 만료되었습니다. 새 기기에서 다시 요청해 주세요.');
    if (m.includes('fingerprint mismatch'))
      throw new HttpError(409, 'fingerprint_mismatch', '두 기기의 지문이 다릅니다. 등록을 멈추고 다시 요청해 주세요.');
    if (m.includes('not rewrapped for the new device'))
      throw new HttpError(
        409,
        'rewrap_incomplete',
        '새 기기로 옮기지 않은 키가 남아 있습니다. 재래핑을 이어서 해 주세요.',
      );
    mapKeyError(e);
    throw new HttpError(409, 'enroll_state', '기기 등록이 이 단계를 진행할 수 있는 상태가 아닙니다.');
  }
  if (c.code === '23505') throw new HttpError(409, 'duplicate', '이미 등록된 기기 키입니다.');
  // 재래핑 제출: 다른 조직 DEK·남의 DEK(RLS 제출 정책 거부)
  if (c.code === '42501') throw new HttpError(409, 'bad_data_key', '이 기기 등록으로 옮길 수 있는 키가 아닙니다.');
  throw e;
}

const selfRevoke = () =>
  new HttpError(
    409,
    'self_revoke',
    '지금 쓰고 있는 이 기기는 여기서 폐기할 수 없습니다. 다른 기기에서 폐기하거나, 쓸 수 있는 기기가 없다면 분실 선언을 이용해 주세요.',
  );
const proofInvalid = () =>
  new HttpError(403, 'device_proof_invalid', '기기 확인 값이 맞지 않거나 만료되었습니다. 처음부터 다시 시도해 주세요.');
/** 증인 소지 증명 불일치(폐기 PoP의 device_proof_invalid와 코드를 나눈다, D-055 재검토 Ib) */
const witnessProofInvalid = () =>
  new HttpError(
    403,
    'witness_proof_invalid',
    '증인 확인 값이 맞지 않습니다. 이 기기에서 [열 수 없는 키 확인]을 처음부터 다시 해 주세요.',
  );

/** 재래핑 제출: 대상·DEK 검사(0017 data_key_wrap_check, assert_dek_owner) 거부를 등록 맥락 문구로(L4). 나머지는 mapEnrollError */
function mapRewrapError(e: unknown): never {
  const c = pg(e);
  if (c.code === 'P0001' && c.message?.includes('witness must be another active device'))
    throw new HttpError(
      409,
      'witness_not_allowed',
      '이 기기는 이 등록을 확인할 수 없습니다(승인 중인 기기·새 기기는 확인 기기가 될 수 없습니다).',
    );
  if (c.code === 'P0001' && c.message?.includes('already rewrapped'))
    throw new HttpError(409, 'already_rewrapped', '이 키는 이미 새 기기로 옮겼습니다. 건너뛸 필요가 없습니다.');
  if (c.code === 'P0001' && (c.message?.includes('wrap target') || c.message?.includes('data key')))
    throw new HttpError(409, 'bad_data_key', '이 기기 등록으로 옮길 수 있는 키가 아닙니다.');
  return mapEnrollError(e);
}

/** INSERT 영향 행 수(node-postgres rowCount, PGlite affectedRows). RETURNING은 bz_app에 SELECT 권한이 없어 못 쓴다 */
const affected = (r: unknown) => {
  const x = r as { rowCount?: number | null; affectedRows?: number };
  return x.rowCount ?? x.affectedRows ?? 0;
};

const Fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const NewDevice = z.object({
  id: z.uuid(),
  alg: z.string(),
  publicKey: z.string(),
  fingerprint: Fingerprint,
  platform: z.string(),
  label: z.string().nullable(),
});
const ApproverChallenge = z.object({
  dataKeyId: z.uuid(),
  alg: z.string(),
  enc: z.string(),
  wrappedDek: z.string(),
  envelope: z.string(),
});
const Proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/** confirm 뒤 단계의 승인 기기 소지 증명(confirm의 approverProof와 같은 값). 헤더라 URL·접근 로그에 남지 않는다 */
const ProofHeaders = z.looseObject({ 'x-approver-proof': Proof.optional() });
const Progress = z.object({
  enrollmentId: z.uuid(),
  status: z.string(),
  rewrapTotal: z.number().int().nullable(),
  rewrapDone: z.number().int(),
});

interface ApproverKey {
  verifiedAt: string;
  alg: string;
  publicKey: Uint8Array;
}

interface DeviceKeyRow {
  alg: string;
  publicKey: Uint8Array;
}

interface EnrollmentRow {
  id: string;
  status: string;
  approver: string | null;
  newDeviceId: string;
  alg: string;
  publicKey: Uint8Array;
  codeVerifiedAt: string | null;
}

export function deviceEnrollmentRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const rules = { ...RATE_RULES, ...deps.rateRules };
  // 운영은 config가 BZ_DEVICE_CODE_PEPPER를 필수로 검증한다. 개발·테스트는 BZ_PEPPER에서 용도별로 파생
  const pepper =
    deps.deviceCodePepper ?? createHmac('sha256', deps.pepper).update('bozone/dev-derived/device-code-pepper').digest();

  /** 승인 단계 공통 문지기: 세션 기기(dev) + 최근 MFA(N25 B, 기기 승인은 TOTP 필수) */
  const approverGate = (req: FastifyRequest): string => {
    const a = req.auth!;
    if (!a.dev) throw new HttpError(403, 'device_required', '승인은 이미 쓰고 있는 기기에서 해 주세요.');
    if (!isMfaFresh(a.mfa_at, now())) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
    return a.dev;
  };

  /** 본인 등록 행 + 새 기기 공개키. 승인 기기 검사는 호출자가 한다 */
  const loadEnrollment = async (tx: Tx, userId: string, id: string) => {
    const e = rowsOf<EnrollmentRow>(
      await tx.execute(sql`select e.id, e.status, e.approver_device_key_id as approver, e.new_device_key_id as "newDeviceId",
                                  d.alg, d.public_key as "publicKey", ${VERIFIED_AT} as "codeVerifiedAt"
                             from app.device_enrollment e join app.device_key d on d.id = e.new_device_key_id
                            where e.id = ${id} and e.user_id = ${userId}`),
    )[0];
    if (!e) throw new HttpError(404, 'not_found', '기기 등록 요청을 찾을 수 없습니다.');
    return e;
  };
  /**
   * c를 기기 공개키로 봉인: 서버 임시 DEK로 c를 봉투 암호화하고 그 DEK를 그 기기에 래핑(crypto-core 공개 API만).
   * 문맥 tenantId 자리(scope)와 필드 유형으로 용도를 나눈다: 승인 = (enrollment_id, 255), 폐기 = (대상 기기 id, 254).
   * HPKE info·AAD와 봉투 AAD에 들어가 다른 용도·실제 DEK 래핑본과 섞이지 않는다. 연 쪽은 unwrapDek → decryptField
   */
  const seal = async (c: Buffer, deviceId: string, k: DeviceKeyRow, scope: string, fieldTypeId: number) => {
    const dek = await createDataKey(randomUUID());
    try {
      const w = await wrapDek(dek, { deviceKeyId: deviceId, alg: k.alg, publicKey: k.publicKey }, { tenantId: scope });
      const env = await encryptField(dek, { tenantId: scope, fieldTypeId }, c);
      return {
        dataKeyId: dek.id,
        alg: w.alg,
        enc: b64url(w.enc),
        wrappedDek: b64url(w.wrappedDek),
        envelope: b64url(env),
      };
    } finally {
      disposeDataKey(dek);
      c.fill(0);
    }
  };
  const sealChallenge = (enrollmentId: string, approverId: string, k: ApproverKey) =>
    seal(
      approverChallenge(pepper, enrollmentId, approverId, k.verifiedAt),
      approverId,
      k,
      enrollmentId,
      APPROVER_CHALLENGE_FIELD_TYPE,
    );
  /** confirm 뒤 단계(재래핑 조회·제출·활성화)의 승인 기기 소지 증명(T1-4 M2). 틀려도 등록은 유지한다(confirm과 달리 종료하지 않음) */
  const assertApproverProof = (e: EnrollmentRow, dev: string, proof: string | undefined) => {
    if (!proof || !e.codeVerifiedAt)
      throw new HttpError(
        403,
        'approver_proof_required',
        '승인한 기기의 확인 값이 필요합니다. 승인 화면을 다시 열어 주세요.',
      );
    const expected = approverChallenge(pepper, e.id, dev, e.codeVerifiedAt);
    const ok = safeEqual(fromB64url(proof), expected);
    expected.fill(0);
    if (!ok)
      throw new HttpError(
        403,
        'approver_proof_required',
        '승인한 기기의 확인 값이 필요합니다. 승인 화면을 다시 열어 주세요.',
      );
  };
  /** 커밋 뒤 알림(개인정보 없음: 기기 이름·id·IP 없이 안내만). 실패해도 처리는 유지(warn) */
  const notify = async (req: FastifyRequest, to: string | null, m: { subject: string; text: string }, what: string) => {
    if (!to) return;
    await deps.mailer.send({ to, ...m }).catch(() => req.log.warn({ mail: what }, 'device mail failed after commit'));
  };
  const emailOf = async (tx: Tx, userId: string) =>
    rowsOf<{ email: string }>(
      await tx.execute(sql`select email::text as email from app.app_user where id = ${userId}`),
    )[0]?.email ?? null;
  const assertApprover = (e: EnrollmentRow, dev: string) => {
    if (e.approver !== dev)
      throw new HttpError(409, 'enroll_state', '이 등록은 코드를 확인한 기기에서만 이어서 진행할 수 있습니다.');
  };
  /** 증인 경로(알림·재래핑) 공통: 본인의 재래핑 중인 등록 + 증인 c(이 등록·이 기기·code_verified_at에 묶임) 대조. 증인 자격은 DB가 본다 */
  const loadWitnessEnrollment = async (tx: Tx, userId: string, enrollmentId: string, dev: string, proof: string) => {
    const e = await loadEnrollment(tx, userId, enrollmentId);
    if (e.status !== 'rewrapping' || !e.codeVerifiedAt)
      throw new HttpError(409, 'enroll_state', '기기 등록이 이 단계를 진행할 수 있는 상태가 아닙니다.');
    const expected = witnessChallenge(pepper, e.id, dev, e.codeVerifiedAt);
    const ok = safeEqual(fromB64url(proof), expected);
    expected.fill(0);
    if (!ok) throw witnessProofInvalid();
    return e;
  };

  return async (app) => {
    const authed = requireAccess(deps.jwtSecret, now);
    const EnrollmentParams = z.object({ id: z.uuid() });

    // 1) 새 기기(B): pending 등록 + 6자리 코드(응답에만). 이전 열린 등록은 DB가 취소한다
    app.post(
      '/devices/enrollments',
      {
        preHandler: authed,
        schema: {
          operationId: 'requestDeviceEnrollment',
          tags: ['devices'],
          body: z.object({
            publicKey: z.string().min(80).max(100),
            alg: z.literal(DEVICE_ALG),
            platform: z.enum(['browser', 'pwa', 'ios_webview', 'android_webview']),
            label: z.string().trim().max(50).optional(),
            storagePersisted: z.boolean().optional(),
          }),
          response: {
            201: z.object({
              enrollmentId: z.uuid(),
              deviceId: z.uuid(),
              code: z.string().regex(/^\d{6}$/),
              fingerprint: Fingerprint,
              expiresAt: z.string(),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        enforce(limiter, reply, [
          { key: `enroll:ip:${ipOf(req)}`, rule: rules.enrollPerIp },
          { key: `enroll:user:${a.sub}`, rule: rules.enrollPerUser },
        ]);
        const pk = fromB64url(req.body.publicKey);
        await assertP256(pk);
        const fp = createHash('sha256').update(pk).digest();
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        const r = await deps.db
          .user(a.sub, async (tx) => {
            const row = rowsOf<{ enrollmentId: string; deviceId: string; expiresAt: string }>(
              await tx.execute(sql`select enrollment_id as "enrollmentId", device_key_id as "deviceId", expires_at::text as "expiresAt"
                from app.device_enroll_request(${pk}::bytea, ${req.body.alg}, ${req.body.platform}, ${req.body.label ?? null},
                  ${req.body.storagePersisted ?? null}, ${enrollCodeHash(pepper, a.sub, fp, code)}::bytea)`),
            )[0]!;
            await audit(tx, req, {
              action: 'device_enroll_request',
              actorId: a.sub,
              entityType: 'device_key',
              entityId: row.deviceId,
            });
            return row;
          })
          .catch(mapEnrollError);
        void reply.header('cache-control', 'no-store');
        return reply.status(201).send({
          enrollmentId: r.enrollmentId,
          deviceId: r.deviceId,
          code,
          fingerprint: hex(fp),
          expiresAt: new Date(r.expiresAt).toISOString(),
        });
      },
    );

    // 진행 상태(두 기기 모두 조회·재개용). 재래핑 중이면 DB가 다시 센다
    app.get(
      '/devices/enrollments/:id',
      {
        preHandler: authed,
        schema: {
          operationId: 'getDeviceEnrollment',
          tags: ['devices'],
          params: EnrollmentParams,
          response: { 200: Progress },
        },
      },
      async (req) => {
        const a = req.auth!;
        const p = await deps.db
          .user(a.sub, async (tx) => {
            await loadEnrollment(tx, a.sub, req.params.id);
            return rowsOf<{ status: string; rewrapTotal: number | null; rewrapDone: number }>(
              await tx.execute(sql`select status, rewrap_total as "rewrapTotal", rewrap_done as "rewrapDone"
                                     from app.device_enroll_progress(${req.params.id})`),
            )[0]!;
          })
          .catch(mapEnrollError);
        return { enrollmentId: req.params.id, ...p };
      },
    );

    // 2) 기존 기기(A): 코드 대조. 시도 횟수는 실패해도 커밋돼야 하므로 트랜잭션 안에서는 결과만 돌려주고 오류는 밖에서 낸다
    app.post(
      '/devices/enrollments/verify',
      {
        preHandler: authed,
        schema: {
          operationId: 'verifyDeviceEnrollmentCode',
          tags: ['devices'],
          body: z.object({ code: z.string().regex(/^\d{6}$/) }),
          response: {
            200: z.object({
              enrollmentId: z.uuid(),
              remainingAttempts: z.number().int(),
              newDevice: NewDevice,
              approverChallenge: ApproverChallenge,
            }),
          },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const v = await deps.db
          .user(a.sub, async (tx) => {
            const open = rowsOf<{ id: string; newDeviceId: string; sha: Uint8Array }>(
              await tx.execute(sql`select e.id, e.new_device_key_id as "newDeviceId", d.public_key_sha256 as sha
                                     from app.device_enrollment e join app.device_key d on d.id = e.new_device_key_id
                                    where e.user_id = ${a.sub} and e.status = 'pending'`),
            )[0];
            if (!open) return null;
            const r = rowsOf<{
              ok: boolean;
              status: string;
              remaining: number;
              enrollmentId: string | null;
              newDeviceId: string | null;
              publicKey: Uint8Array | null;
              sha: Uint8Array | null;
              platform: string | null;
              label: string | null;
            }>(
              await tx.execute(sql`select ok, status, remaining_attempts as remaining, enrollment_id as "enrollmentId",
                  new_device_key_id as "newDeviceId", public_key as "publicKey", public_key_sha256 as sha, platform, label
                from app.device_enroll_verify_code(${dev}, ${enrollCodeHash(pepper, a.sub, open.sha, req.body.code)}::bytea)`),
            )[0]!;
            // 코드가 맞으면 소지 증명 봉인에 쓸 승인 기기 공개키·코드 대조 시각(같은 트랜잭션에서 방금 기록된 값)
            const approverKey = r.ok
              ? rowsOf<ApproverKey>(
                  await tx.execute(sql`select ${VERIFIED_AT} as "verifiedAt", a.alg, a.public_key as "publicKey"
                    from app.device_enrollment e join app.device_key a on a.id = e.approver_device_key_id
                   where e.id = ${r.enrollmentId}`),
                )[0]
              : undefined;
            if (r.status !== 'none')
              await audit(tx, req, {
                action: 'device_approve',
                actorId: a.sub,
                entityType: 'device_key',
                entityId: open.newDeviceId,
                meta: { outcome: r.ok ? 'code_verified' : r.status === 'pending' ? 'code_mismatch' : r.status },
              });
            return { ...r, approverKey };
          })
          .catch(mapEnrollError);
        if (!v || v.status === 'none')
          throw new HttpError(
            404,
            'no_pending_enrollment',
            '진행 중인 기기 등록 요청이 없습니다. 새 기기에서 먼저 요청해 주세요.',
          );
        if (v.status === 'expired')
          throw new HttpError(410, 'enroll_expired', '등록 요청이 만료되었습니다. 새 기기에서 다시 요청해 주세요.');
        if (v.status === 'locked')
          throw new HttpError(
            423,
            'enroll_locked',
            '코드를 5번 틀려 등록 요청이 잠겼습니다. 새 기기에서 다시 요청해 주세요.',
          );
        if (!v.ok) throw new HttpError(400, 'enroll_code_invalid', `코드가 맞지 않습니다(남은 시도 ${v.remaining}회).`);
        return {
          enrollmentId: v.enrollmentId!,
          remainingAttempts: v.remaining,
          newDevice: {
            id: v.newDeviceId!,
            alg: DEVICE_ALG,
            publicKey: b64url(v.publicKey!),
            fingerprint: hex(v.sha!),
            platform: v.platform!,
            label: v.label,
          },
          approverChallenge: await sealChallenge(v.enrollmentId!, dev, v.approverKey!),
        };
      },
    );

    // 3) 지문 확인(두 화면 대조 후) + 승인 기기 소지 증명. 승인 기기 = 세션 dev. 통과하면 재래핑 시작(재래핑·활성화는 approver = dev로 묶여 이 관문 뒤에 있다)
    app.post(
      '/devices/enrollments/:id/confirm',
      {
        preHandler: authed,
        schema: {
          operationId: 'confirmDeviceEnrollment',
          tags: ['devices'],
          params: EnrollmentParams,
          body: z.object({
            fingerprint: Fingerprint,
            // verify 응답 approverChallenge를 승인 기기 개인키로 연 32바이트(base64url)
            approverProof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          }),
          response: { 200: z.object({ enrollmentId: z.uuid(), rewrapTotal: z.number().int() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        let newDeviceId: string | undefined;
        const total = await deps.db
          .user(a.sub, async (tx) => {
            const e = await loadEnrollment(tx, a.sub, req.params.id);
            assertApprover(e, dev);
            if (e.status !== 'code_verified' || !e.codeVerifiedAt)
              throw new HttpError(409, 'enroll_state', '기기 등록이 이 단계를 진행할 수 있는 상태가 아닙니다.');
            newDeviceId = e.newDeviceId;
            const expected = approverChallenge(pepper, e.id, dev, e.codeVerifiedAt);
            const ok = safeEqual(fromB64url(req.body.approverProof), expected);
            expected.fill(0);
            if (!ok) {
              // 소지 증명 실패 = 등록 종료(0017은 code_verified 상태의 시도 횟수를 늘릴 수단이 없어 남은 시도를 모두 쓴 것과 같게 한다).
              // 새 기기 폐기 → 정리 트리거가 등록을 취소. 실패 기록이 커밋되도록 HTTP 오류는 트랜잭션 밖에서 낸다
              await tx.execute(sql`select app.device_revoke(${e.newDeviceId}, 'user_revoked')`);
              await audit(tx, req, {
                action: 'device_approve',
                actorId: a.sub,
                entityType: 'device_key',
                entityId: e.newDeviceId,
                meta: { outcome: 'proof_mismatch' },
              });
              return null;
            }
            const t = rowsOf<{ total: number }>(
              await tx.execute(sql`select rewrap_total as total
                from app.device_enroll_confirm(${req.params.id}, ${dev}, ${Buffer.from(req.body.fingerprint, 'hex')}::bytea)`),
            )[0]!.total;
            await audit(tx, req, {
              action: 'device_approve',
              actorId: a.sub,
              entityType: 'device_key',
              entityId: e.newDeviceId,
              meta: { outcome: 'fingerprint_confirmed' },
            });
            return t;
          })
          .catch(async (err: unknown) => {
            // 지문 불일치(키 바꿔치기 신호)는 함수 거부로 롤백되므로 감사를 별도 트랜잭션에 남긴다(L2)
            if (newDeviceId && pg(err).message?.includes('fingerprint mismatch')) {
              const entityId = newDeviceId;
              await deps.db
                .user(a.sub, (tx) =>
                  audit(tx, req, {
                    action: 'device_approve',
                    actorId: a.sub,
                    entityType: 'device_key',
                    entityId,
                    meta: { outcome: 'fingerprint_mismatch' },
                  }),
                )
                .catch(() => req.log.warn('device_approve fingerprint_mismatch audit failed'));
            }
            return mapEnrollError(err);
          });
        if (total === null)
          throw new HttpError(
            403,
            'approver_proof_invalid',
            '승인 기기 확인에 실패해 등록을 취소했습니다. 새 기기에서 다시 요청해 주세요.',
          );
        return { enrollmentId: req.params.id, rewrapTotal: total };
      },
    );

    // 3-1) 재봉인(재개): c는 결정적이라 상태 없이 같은 값을 다시 봉인한다(T1-1 재검토 R3·T1-3 L4). 지문 확인 전(code_verified)이면
    //      새 기기 정보로 지문을 대조한 뒤 confirm한다. 승인 기기 = 세션 dev, 승인 기기 공개키로만 열린다
    app.get(
      '/devices/enrollments/:id/challenge',
      {
        preHandler: authed,
        schema: {
          operationId: 'getEnrollmentChallenge',
          tags: ['devices'],
          params: EnrollmentParams,
          response: {
            200: z.object({
              enrollmentId: z.uuid(),
              status: z.enum(['code_verified', 'rewrapping']),
              newDevice: NewDevice,
              approverChallenge: ApproverChallenge,
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const r = await deps.db
          .user(a.sub, async (tx) => {
            const e = await loadEnrollment(tx, a.sub, req.params.id);
            assertApprover(e, dev);
            if ((e.status !== 'code_verified' && e.status !== 'rewrapping') || !e.codeVerifiedAt)
              throw new HttpError(409, 'enroll_state', '기기 등록이 이 단계를 진행할 수 있는 상태가 아닙니다.');
            const n = rowsOf<{ sha: Uint8Array; platform: string; label: string | null }>(
              await tx.execute(
                sql`select public_key_sha256 as sha, platform, label from app.device_key where id = ${e.newDeviceId}`,
              ),
            )[0]!;
            const k = rowsOf<DeviceKeyRow>(
              await tx.execute(sql`select alg, public_key as "publicKey" from app.device_key
                                    where id = ${dev} and user_id = ${a.sub} and status = 'active'`),
            )[0];
            if (!k) throw new HttpError(403, 'device_required', '승인은 이미 쓰고 있는 기기에서 해 주세요.');
            return { e, n, k, verifiedAt: e.codeVerifiedAt };
          })
          .catch(mapEnrollError);
        void reply.header('cache-control', 'no-store');
        return {
          enrollmentId: r.e.id,
          status: r.e.status as 'code_verified' | 'rewrapping',
          newDevice: {
            id: r.e.newDeviceId,
            alg: r.e.alg,
            publicKey: b64url(r.e.publicKey),
            fingerprint: hex(r.n.sha),
            platform: r.n.platform,
            label: r.n.label,
          },
          approverChallenge: await sealChallenge(r.e.id, dev, { ...r.k, verifiedAt: r.verifiedAt }),
        };
      },
    );

    // 4) 재래핑할 DEK 페이지 + 이 기기(승인 기기) 앞 래핑본. approverWrap이 null이면 이 기기로 풀 수 없는 DEK(N1, 처리는 5-1 건너뛰기, D-055)
    app.get(
      '/devices/enrollments/:id/rewrap',
      {
        preHandler: authed,
        schema: {
          operationId: 'listEnrollmentRewrap',
          tags: ['devices'],
          params: EnrollmentParams,
          headers: ProofHeaders,
          querystring: z.object({
            after: z.uuid().optional(),
            limit: z.coerce.number().int().min(1).max(500).default(100),
          }),
          response: {
            200: z.object({
              enrollmentId: z.uuid(),
              newDevice: z.object({ id: z.uuid(), alg: z.string(), publicKey: z.string() }),
              items: z.array(
                z.object({
                  dataKeyId: z.uuid(),
                  tenantId: z.uuid(),
                  approverWrap: z.object({ alg: z.string(), enc: z.string(), wrappedDek: z.string() }).nullable(),
                }),
              ),
              nextAfter: z.uuid().nullable(),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const { e, missing, roles } = await deps.db
          .user(a.sub, async (tx) => {
            const e = await loadEnrollment(tx, a.sub, req.params.id);
            assertApprover(e, dev);
            // 재래핑 단계가 아니면 아래 DB 함수가 409 enroll_state로 거부한다(기존 동작)
            if (e.status === 'rewrapping') assertApproverProof(e, dev, req.headers['x-approver-proof']);
            const missing = rowsOf<{ dataKeyId: string; tenantId: string }>(
              await tx.execute(sql`select data_key_id as "dataKeyId", tenant_id as "tenantId"
                from app.device_enroll_missing(${req.params.id}, ${req.query.after ?? null}::uuid, ${req.query.limit})`),
            );
            const roles = new Map(
              rowsOf<{ tenantId: string; role: TenantRole }>(
                await tx.execute(
                  sql`select tenant_id as "tenantId", role::text as role from app.membership where user_id = ${a.sub}`,
                ),
              ).map((m) => [m.tenantId, m.role]),
            );
            return { e, missing, roles };
          })
          .catch(mapEnrollError);
        const wraps = new Map<string, { alg: string; enc: string; wrappedDek: string }>();
        for (const tenantId of new Set(missing.map((m) => m.tenantId))) {
          const role = roles.get(tenantId);
          if (!role) continue; // 소속 기록이 없는 조직의 DEK는 이 경로로 읽지 못한다 → approverWrap null
          const ids = missing.filter((m) => m.tenantId === tenantId).map((m) => m.dataKeyId);
          for (const w of await ownDeviceWraps(deps.db, { tenantId, userId: a.sub, role, deviceId: dev }, ids))
            wraps.set(w.dataKeyId, { alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) });
        }
        void reply.header('cache-control', 'no-store');
        return {
          enrollmentId: e.id,
          newDevice: { id: e.newDeviceId, alg: e.alg, publicKey: b64url(e.publicKey) },
          items: missing.map((m) => ({ ...m, approverWrap: wraps.get(m.dataKeyId) ?? null })),
          nextAfter: missing.length === req.query.limit ? missing.at(-1)!.dataKeyId : null,
        };
      },
    );

    // 5) 재래핑본 업로드(새 기기 앞). 대상 기기는 등록 행에서 정한다(본문으로 받지 않음). 조직별 한 트랜잭션, 이미 낸 것은 건너뛴다(재개)
    app.post(
      '/devices/enrollments/:id/rewrap',
      {
        preHandler: authed,
        schema: {
          operationId: 'submitEnrollmentRewrap',
          tags: ['devices'],
          params: EnrollmentParams,
          headers: ProofHeaders,
          body: z.object({
            wraps: z
              .array(z.object({ dataKeyId: z.uuid(), tenantId: z.uuid(), alg: z.string(), enc: B64, wrappedDek: B64 }))
              .min(1)
              .max(500),
          }),
          response: { 200: Progress.extend({ skipped: z.number().int() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        let skipped = 0;
        const { e, roles } = await deps.db
          .user(a.sub, async (tx) => {
            const e = await loadEnrollment(tx, a.sub, req.params.id);
            assertApprover(e, dev);
            if (e.status !== 'rewrapping')
              throw new HttpError(409, 'enroll_state', '지문 확인을 마친 등록만 재래핑할 수 있습니다.');
            assertApproverProof(e, dev, req.headers['x-approver-proof']);
            const roles = new Map(
              rowsOf<{ tenantId: string; role: TenantRole }>(
                await tx.execute(
                  sql`select tenant_id as "tenantId", role::text as role from app.membership where user_id = ${a.sub}`,
                ),
              ).map((m) => [m.tenantId, m.role]),
            );
            return { e, roles };
          })
          .catch(mapEnrollError);
        for (const tenantId of new Set(req.body.wraps.map((w) => w.tenantId))) {
          const role = roles.get(tenantId);
          if (!role) throw new HttpError(409, 'bad_data_key', '이 기기 등록으로 옮길 수 있는 키가 아닙니다.');
          await deps.db
            .tenant({ tenantId, userId: a.sub, role }, async (tx) => {
              let n = 0;
              for (const w of req.body.wraps.filter((x) => x.tenantId === tenantId))
                if (
                  affected(
                    await tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                  values (${w.dataKeyId}, ${e.newDeviceId}, ${w.alg}, ${fromB64url(w.enc)}::bytea, ${fromB64url(w.wrappedDek)}::bytea)
                  on conflict do nothing`),
                  ) === 0
                )
                  n++;
              return n;
            })
            .then((n) => (skipped += n))
            .catch(mapRewrapError);
        }
        const p = await deps.db
          .user(a.sub, async (tx) =>
            rowsOf<{ status: string; rewrapTotal: number | null; rewrapDone: number }>(
              await tx.execute(sql`select status, rewrap_total as "rewrapTotal", rewrap_done as "rewrapDone"
                                     from app.device_enroll_progress(${req.params.id})`),
            ),
          )
          .catch(mapEnrollError);
        // skipped: 이미 래핑본이 있어 건너뛴 수(L1). 앞서 낸 래핑본은 바꿀 수 없다 — 잘못 냈다면 등록을 다시 요청해야 한다
        return { enrollmentId: req.params.id, ...p[0]!, skipped };
      },
    );

    // 5-1) 열 수 없는 DEK 건너뛰기(T1-4 M3, D-055): 승인 기기가 자기 래핑본을 열지 못한 DEK를 새 기기에 대해 '복구 불가'로 표식하고
    //      그 DEK의 필드를 재입력 대상으로 만든다(0025, 감사는 DB). 게이트는 재래핑 제출과 같다(세션 dev + 최근 MFA + x-approver-proof).
    //      다른 active 기기가 열 수 있을 수 있으면 건너뛰지 않고 409 other_device_can_open(승인 기기의 알림은 커밋한다)
    app.post(
      '/devices/enrollments/:id/rewrap/skip',
      {
        preHandler: authed,
        schema: {
          operationId: 'skipUnrecoverableDataKey',
          tags: ['devices'],
          params: EnrollmentParams,
          headers: ProofHeaders,
          body: z.object({ dataKeyId: z.uuid() }),
          response: {
            // reentries = 새 재입력 표시, reentriesDeferred = 진행 중 비-draft 청구라 표시를 보류한 필드 수(검토 L1)
            200: Progress.extend({ reentries: z.number().int(), reentriesDeferred: z.number().int() }),
          },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const r = await deps.db
          .user(a.sub, async (tx) => {
            const e = await loadEnrollment(tx, a.sub, req.params.id);
            assertApprover(e, dev);
            if (e.status !== 'rewrapping')
              throw new HttpError(409, 'enroll_state', '지문 확인을 마친 등록만 재래핑할 수 있습니다.');
            assertApproverProof(e, dev, req.headers['x-approver-proof']);
            const s = rowsOf<{ outcome: 'skipped' | 'other_device'; reentries: number; deferred: number }>(
              await tx.execute(sql`select outcome, reentries, deferred
                from app.device_enroll_skip_unrecoverable(${req.params.id}, ${dev}, ${req.body.dataKeyId})`),
            )[0]!;
            if (s.outcome === 'other_device') return null;
            const p = rowsOf<{ status: string; rewrapTotal: number | null; rewrapDone: number }>(
              await tx.execute(sql`select status, rewrap_total as "rewrapTotal", rewrap_done as "rewrapDone"
                                     from app.device_enroll_progress(${req.params.id})`),
            )[0]!;
            return { ...p, reentries: s.reentries, reentriesDeferred: s.deferred };
          })
          .catch(mapRewrapError);
        // 승인 기기의 '열 수 없음' 알림은 커밋됐다. 다른 기기가 이 등록에서 확인(증인)하거나, 그 기기에서 승인을 다시 하게 안내한다
        if (r === null)
          throw new HttpError(
            409,
            'other_device_can_open',
            '다른 기기에 이 키가 있습니다. 그 기기에서 [내 기기 > 열 수 없는 키 확인]을 하거나, 새 기기에서 다시 요청해 그 기기에서 승인해 주세요.',
          );
        return { enrollmentId: req.params.id, ...r };
      },
    );

    // 5-2) 증인 확인(D-055 L2): 같은 사용자의 다른 active 기기(승인 기기·새 기기 아님)가 열린 등록에서 승인 기기가 열 수 없다고 알린 DEK를
    //      자기 래핑본으로 열어 본다. 응답 = 이 기기 공개키로 봉인한 증인 c + 확인할 DEK와 이 기기 앞 래핑본 + 새 기기(공개키·지문, 열 수 있는
    //      키를 옮길 때 브라우저가 지문을 공개키로 다시 계산하고 사람이 새 기기 화면과 대조한다, D053-M3a). 확인할 것이 없으면 404
    app.get(
      '/devices/enrollments/witness',
      {
        preHandler: authed,
        schema: {
          operationId: 'getEnrollmentWitness',
          tags: ['devices'],
          response: {
            200: z.object({
              enrollmentId: z.uuid(),
              challenge: ApproverChallenge,
              newDevice: NewDevice,
              items: z.array(
                z.object({
                  dataKeyId: z.uuid(),
                  tenantId: z.uuid(),
                  wrap: z.object({ alg: z.string(), enc: z.string(), wrappedDek: z.string() }),
                }),
              ),
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const r = await deps.db.user(a.sub, async (tx) => {
          const items = rowsOf<{ enrollmentId: string; dataKeyId: string; tenantId: string }>(
            await tx.execute(sql`select enrollment_id as "enrollmentId", data_key_id as "dataKeyId", tenant_id as "tenantId"
                                   from app.device_enroll_witness_items(${dev})`),
          );
          if (!items.length) return null;
          const e = await loadEnrollment(tx, a.sub, items[0]!.enrollmentId);
          const n = rowsOf<{ sha: Uint8Array; platform: string; label: string | null }>(
            await tx.execute(
              sql`select public_key_sha256 as sha, platform, label from app.device_key where id = ${e.newDeviceId}`,
            ),
          )[0]!;
          const k = rowsOf<DeviceKeyRow>(
            await tx.execute(sql`select alg, public_key as "publicKey" from app.device_key
                                  where id = ${dev} and user_id = ${a.sub} and status = 'active'`),
          )[0]!;
          const roles = new Map(
            rowsOf<{ tenantId: string; role: TenantRole }>(
              await tx.execute(
                sql`select tenant_id as "tenantId", role::text as role from app.membership where user_id = ${a.sub}`,
              ),
            ).map((m) => [m.tenantId, m.role]),
          );
          return { e, n, k, items, roles };
        });
        if (!r || !r.e.codeVerifiedAt)
          throw new HttpError(404, 'not_found', '이 기기에서 확인할 열 수 없는 키가 없습니다.');
        const wraps = new Map<string, { alg: string; enc: string; wrappedDek: string }>();
        for (const tenantId of new Set(r.items.map((m) => m.tenantId))) {
          const role = r.roles.get(tenantId);
          if (!role) continue;
          const ids = r.items.filter((m) => m.tenantId === tenantId).map((m) => m.dataKeyId);
          for (const w of await ownDeviceWraps(deps.db, { tenantId, userId: a.sub, role, deviceId: dev }, ids))
            wraps.set(w.dataKeyId, { alg: w.alg, enc: b64url(w.enc), wrappedDek: b64url(w.wrappedDek) });
        }
        void reply.header('cache-control', 'no-store');
        return {
          enrollmentId: r.e.id,
          challenge: await seal(
            witnessChallenge(pepper, r.e.id, dev, r.e.codeVerifiedAt),
            dev,
            r.k,
            r.e.id,
            WITNESS_CHALLENGE_FIELD_TYPE,
          ),
          newDevice: {
            id: r.e.newDeviceId,
            alg: r.e.alg,
            publicKey: b64url(r.e.publicKey),
            fingerprint: hex(r.n.sha),
            platform: r.n.platform,
            label: r.n.label,
          },
          items: r.items.flatMap((m) => {
            const wrap = wraps.get(m.dataKeyId);
            return wrap ? [{ dataKeyId: m.dataKeyId, tenantId: m.tenantId, wrap }] : [];
          }),
        };
      },
    );

    // 5-3) 증인 알림: 이 기기도 그 DEK를 열 수 없다(증인 c 대조 뒤 DB가 같은 등록 안에서만 유효한 표식을 남긴다). 승인 기기가 다시 건너뛰면 통과한다
    app.post(
      '/devices/enrollments/witness',
      {
        preHandler: authed,
        schema: {
          operationId: 'reportUnopenableDataKey',
          tags: ['devices'],
          body: z.object({ enrollmentId: z.uuid(), dataKeyId: z.uuid(), proof: Proof }),
          response: { 200: z.object({ enrollmentId: z.uuid(), dataKeyId: z.uuid(), recorded: z.boolean() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const { enrollmentId, dataKeyId, proof } = req.body;
        const recorded = await deps.db
          .user(a.sub, async (tx) => {
            await loadWitnessEnrollment(tx, a.sub, enrollmentId, dev, proof);
            return rowsOf<{ ok: boolean }>(
              await tx.execute(
                sql`select app.device_enroll_report_unopenable(${enrollmentId}, ${dev}, ${dataKeyId}) ok`,
              ),
            )[0]!.ok;
          })
          .catch(mapRewrapError);
        return { enrollmentId, dataKeyId, recorded };
      },
    );

    // 5-4) 증인 재래핑(D053-M3a, 0026): 증인이 열 수 있는 키(승인 기기가 이 등록에서 열 수 없다고 알린 DEK)를 새 기기 공개키로 재래핑해 낸다.
    //      게이트 = 세션 dev(증인) + 최근 MFA + 증인 c(5-3과 같은 값). fingerprint = 증인 브라우저가 공개키로 다시 계산하고 사람이 새 기기 화면과
    //      대조한 지문 — DB가 새 기기 지문과 같은지 본다. 대상 기기는 등록 행에서 정한다. 한 트랜잭션, 이미 있는 래핑본은 건너뛴다(재개)
    app.post(
      '/devices/enrollments/witness/rewrap',
      {
        preHandler: authed,
        schema: {
          operationId: 'submitWitnessRewrap',
          tags: ['devices'],
          body: z.object({
            enrollmentId: z.uuid(),
            proof: Proof,
            fingerprint: Fingerprint,
            wraps: z
              .array(z.object({ dataKeyId: z.uuid(), alg: z.string(), enc: B64, wrappedDek: B64 }))
              .min(1)
              .max(500),
          }),
          response: {
            200: z.object({ enrollmentId: z.uuid(), rewrapped: z.number().int(), skipped: z.number().int() }),
          },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const { enrollmentId, proof, fingerprint, wraps } = req.body;
        const fp = Buffer.from(fingerprint, 'hex');
        let newDeviceId: string | undefined;
        const rewrapped = await deps.db
          .user(a.sub, async (tx) => {
            newDeviceId = (await loadWitnessEnrollment(tx, a.sub, enrollmentId, dev, proof)).newDeviceId;
            let n = 0;
            for (const w of wraps)
              if (
                rowsOf<{ ok: boolean }>(
                  await tx.execute(sql`select app.device_enroll_witness_rewrap(${enrollmentId}, ${dev}, ${fp}::bytea,
                    ${w.dataKeyId}, ${w.alg}, ${fromB64url(w.enc)}::bytea, ${fromB64url(w.wrappedDek)}::bytea) ok`),
                )[0]!.ok
              )
                n++;
            return n;
          })
          .catch(async (err: unknown) => {
            // 지문 불일치(키 바꿔치기 신호)는 함수 거부로 롤백되므로 confirm과 같이 감사를 별도 트랜잭션에 남긴다(M3a 검토 L2)
            if (newDeviceId && pg(err).message?.includes('fingerprint mismatch')) {
              const entityId = newDeviceId;
              await deps.db
                .user(a.sub, (tx) =>
                  audit(tx, req, {
                    action: 'device_witness_rewrap',
                    actorId: a.sub,
                    entityType: 'device_key',
                    entityId,
                    meta: { outcome: 'fingerprint_mismatch' },
                  }),
                )
                .catch(() => req.log.warn('device_witness_rewrap fingerprint_mismatch audit failed'));
            }
            return mapRewrapError(err);
          });
        // skipped: 새 기기 래핑본이 이미 있어 바꾸지 않은 수(재시도·승인 기기가 먼저 낸 경우)
        return { enrollmentId, rewrapped, skipped: wraps.length - rewrapped };
      },
    );

    // 6) 활성화: 누락 0일 때만(DB가 세대 잠금으로 원자성 보장). 커밋 뒤 알림 메일(T1-4 M1)
    app.post(
      '/devices/enrollments/:id/activate',
      {
        preHandler: authed,
        schema: {
          operationId: 'activateDeviceEnrollment',
          tags: ['devices'],
          params: EnrollmentParams,
          headers: ProofHeaders,
          response: { 200: z.object({ deviceId: z.uuid() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        const dev = approverGate(req);
        const r = await deps.db
          .user(a.sub, async (tx) => {
            const e = await loadEnrollment(tx, a.sub, req.params.id);
            assertApprover(e, dev);
            // 재래핑 단계가 아니면 아래 DB 함수가 거부한다(기존 동작: enroll_state·no_active_keys)
            if (e.status === 'rewrapping') assertApproverProof(e, dev, req.headers['x-approver-proof']);
            const d = rowsOf<{ id: string }>(
              await tx.execute(sql`select app.device_enroll_activate(${req.params.id}) id`),
            )[0]!.id;
            await audit(tx, req, {
              action: 'device_rewrap_done',
              actorId: a.sub,
              entityType: 'device_key',
              entityId: d,
            });
            return { id: d, to: await emailOf(tx, a.sub) };
          })
          .catch(mapEnrollError);
        await notify(req, r.to, DEVICE_MAILS.activated, 'device_activated');
        return { deviceId: r.id };
      },
    );

    // 폐기 소지 증명 challenge(T1-4 H1): 남는 다른 active 기기(세션 dev)의 공개키로 봉인한 c. 상태 없이 발급 시각으로 다시 계산한다.
    // dev = 대상(자기 폐기)은 거부 — '이 기기'는 다른 기기에서 폐기하거나, 쓸 수 있는 기기가 없으면 분실 선언(유예) 경로
    app.post(
      '/devices/:id/revoke/challenge',
      {
        preHandler: authed,
        schema: {
          operationId: 'getRevokeChallenge',
          tags: ['devices'],
          params: z.object({ id: z.uuid() }),
          response: {
            200: z.object({
              deviceId: z.uuid(),
              issuedAt: z.number().int(),
              expiresAt: z.string(),
              challenge: ApproverChallenge,
            }),
          },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        if (!isMfaFresh(a.mfa_at, now())) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
        if (!a.dev) throw new HttpError(403, 'device_required', '기기 폐기는 이미 쓰고 있는 다른 기기에서 해 주세요.');
        const dev = a.dev;
        if (dev === req.params.id) throw selfRevoke();
        const k = await deps.db.user(a.sub, async (tx) => {
          const ds = rowsOf<{ id: string } & DeviceKeyRow>(
            await tx.execute(sql`select id, alg, public_key as "publicKey" from app.device_key
                                  where user_id = ${a.sub} and status = 'active' and id in (${req.params.id}, ${dev})`),
          );
          if (!ds.some((d) => d.id === req.params.id))
            throw new HttpError(404, 'device_not_found', '폐기할 수 있는 기기가 아닙니다.');
          const k = ds.find((d) => d.id === dev);
          if (!k) throw new HttpError(403, 'device_required', '기기 폐기는 이미 쓰고 있는 다른 기기에서 해 주세요.');
          return k;
        });
        const issuedAt = now();
        const c = revokeChallenge(pepper, {
          userId: a.sub,
          sid: a.sid,
          targetId: req.params.id,
          deviceId: dev,
          issuedAt,
        });
        void reply.header('cache-control', 'no-store');
        return {
          deviceId: req.params.id,
          issuedAt,
          expiresAt: new Date(issuedAt + REVOKE_PROOF_TTL_MS).toISOString(),
          challenge: await seal(c, dev, k, req.params.id, REVOKE_CHALLENGE_FIELD_TYPE),
        };
      },
    );

    // 기기 폐기(본인). 최근 MFA 필요(pending 포함, T1-4 L2), 마지막 active 기기는 거부(남은 기기가 없으면 데이터를 영구히 잃는다).
    // active 기기는 남는 다른 active 기기의 소지 증명(proof·issuedAt) + 세션 생존 확인(T1-4 H1). 커밋 뒤 알림 메일
    app.post(
      '/devices/:id/revoke',
      {
        preHandler: authed,
        schema: {
          operationId: 'revokeDevice',
          tags: ['devices'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            reason: z.enum(['user_revoked', 'lost', 'storage_cleared']).default('user_revoked'),
            // active 기기 폐기에만 필요: getRevokeChallenge의 challenge를 세션 기기 개인키로 연 32바이트와 그 issuedAt
            proof: Proof.optional(),
            issuedAt: z.number().int().optional(),
          }),
          response: { 200: z.object({ deviceId: z.uuid(), status: z.literal('revoked') }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        const { reason, proof, issuedAt } = req.body;
        const at = now();
        const to = await deps.db
          .user(a.sub, async (tx) => {
            // 사용자 단위 직렬화: 동시 폐기 두 건이 각자 'active 2대'를 보고 둘 다 통과해 0대가 되지 않게(M1, 0007:428 선례).
            // READ COMMITTED라 잠금 뒤 select는 앞선 폐기 커밋을 본다
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('bz:device-revoke:' || ${a.sub}, 0))`);
            const ds = rowsOf<{ id: string; status: string }>(
              await tx.execute(
                sql`select id, status from app.device_key where user_id = ${a.sub} and status in ('pending','active')`,
              ),
            );
            const target = ds.find((d) => d.id === req.params.id);
            if (!target) throw new HttpError(404, 'device_not_found', '폐기할 수 있는 기기가 아닙니다.');
            if (!isMfaFresh(a.mfa_at, at)) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
            const active = target.status === 'active';
            if (active) {
              if (ds.filter((d) => d.status === 'active').length <= 1)
                throw new HttpError(
                  409,
                  'last_device',
                  '마지막 기기는 폐기할 수 없습니다. 기기를 잃었다면 분실 선언을 이용해 주세요.',
                );
              const dev = a.dev;
              if (!dev || !proof || issuedAt === undefined)
                throw new HttpError(
                  403,
                  'device_proof_required',
                  '기기 폐기는 남아 있는 다른 기기에서 확인해야 합니다. 그 기기에서 다시 시도해 주세요.',
                );
              if (dev === target.id) throw selfRevoke();
              if (!ds.some((d) => d.id === dev && d.status === 'active')) throw proofInvalid();
              if (issuedAt > at || at - issuedAt > REVOKE_PROOF_TTL_MS) throw proofInvalid();
              const expected = revokeChallenge(pepper, {
                userId: a.sub,
                sid: a.sid,
                targetId: target.id,
                deviceId: dev,
                issuedAt,
              });
              const ok = safeEqual(fromB64url(proof), expected);
              expected.fill(0);
              if (!ok) throw proofInvalid();
              // 세션 생존 확인: 같은 dev를 다시 기록(동작 변화 없음). 폐기·만료된 세션이면 예외 → 401(무상태 access만 남은 경우, S1b)
              await tx.execute(sql`select app.auth_session_bind_device(${a.sid}, ${dev})`);
            }
            await tx.execute(sql`select app.device_revoke(${req.params.id}, ${reason})`);
            await audit(tx, req, {
              action: 'device_revoke',
              actorId: a.sub,
              entityType: 'device_key',
              entityId: req.params.id,
              meta: { reason },
            });
            return active ? emailOf(tx, a.sub) : null;
          })
          .catch((e: unknown) => {
            const m = pg(e).message ?? '';
            if (m.includes('not a live device'))
              throw new HttpError(404, 'device_not_found', '폐기할 수 있는 기기가 아닙니다.');
            if (m.includes('bind device: session not found'))
              throw new HttpError(401, 'unauthorized', '다시 로그인해 주세요.');
            if (m.includes('bind device: not an active device')) throw proofInvalid();
            return mapEnrollError(e);
          });
        await notify(req, to, DEVICE_MAILS.revoked, 'device_revoked');
        return { deviceId: req.params.id, status: 'revoked' as const };
      },
    );
  };
}
