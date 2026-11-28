// 서버 단일 암·복호화 경로(D-060 ③, SE-06). 평문을 만드는 코드는 이 파일 하나다.
// - 쓰기: 테넌트 active DEK(keyring)로 봉투를 만든다. 복호화: 봉투 헤더 dek_id 로 키를 고른다(AAD 기반, 세션 테넌트와 다르면 거부).
// - 키를 빌리는 일(keyring → bz_crypto 트랜잭션)은 업무 트랜잭션 밖에서 한다.
// - 전체값 열람(K7, D-061 ⑦): 권한(담당 설계사·owner 본인 고객만, assistant·admin 불가) → 세션 active + 기기 → TOTP 5분.
// - 오류에는 평문·키·봉투를 싣지 않는다(코드와 고정 문구만).
import { readEnvelopeHeader } from '@bozone/crypto-core';
import { authorizeRole, ENC_FIELD_TYPE_IDS, maskRrn, type EncFieldType } from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import type { AuthDeps } from '../../auth/config.js';
import { audit } from '../../audit.js';
import { rowsOf, type Tx } from '../../db.js';
import { HttpError } from '../../plugins/auth.js';
import { isMfaFresh } from '../../plugins/tenant.js';
import { openEnvelope, sealEnvelope } from './envelope.js';
import { DbTenantKeyStore } from './key-store.js';
import { KeyringError, TenantKeyring } from './keyring.js';

type Deps = Pick<AuthDeps, 'db' | 'kek' | 'now'>;

const rings = new WeakMap<Deps, TenantKeyring>();
function keyringOf(deps: Deps): TenantKeyring {
  let r = rings.get(deps);
  if (!r) {
    if (!deps.kek)
      throw new HttpError(503, 'kek_unavailable', '암호화 키가 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.');
    r = new TenantKeyring(deps.kek, new DbTenantKeyStore(deps.db), deps.now ? { now: deps.now } : {});
    rings.set(deps, r);
  }
  return r;
}

/** 앱 종료 때 캐시 키를 0으로 채운다 */
export function closeSensitive(deps: Deps): void {
  rings.get(deps)?.close();
  rings.delete(deps);
}

/** 평문 하나를 테넌트 DEK 봉투로 만든다(field type = 항목 종류) */
export async function sealField(deps: Deps, tenantId: string, field: EncFieldType, plaintext: string): Promise<Buffer> {
  const ft = ENC_FIELD_TYPE_IDS[field];
  return keyringOf(deps).withActiveKey(tenantId, 'tenant_dek', (k) =>
    sealEnvelope(k.key, tenantId, k.id, ft, Buffer.from(plaintext, 'utf8')),
  );
}

const LEGACY = '이 값은 옛 방식(기기 암호화)으로 저장돼 열 수 없습니다. 값을 다시 입력해 주세요.';

/** 봉투를 연다. 기기 래핑 DEK(옛 브라우저 경로) 봉투는 서버가 열 수 없어 409 legacy_ciphertext(재입력 정책) */
export async function openField(deps: Deps, tenantId: string, field: EncFieldType, env: Uint8Array): Promise<string> {
  const ft = ENC_FIELD_TYPE_IDS[field];
  let h: ReturnType<typeof readEnvelopeHeader>;
  try {
    h = readEnvelopeHeader(env);
  } catch {
    throw new HttpError(500, 'decrypt_failed', '민감 값을 열지 못했습니다.');
  }
  if (h.fieldTypeId !== ft) throw new HttpError(500, 'decrypt_failed', '민감 값을 열지 못했습니다.');
  try {
    return await keyringOf(deps).withKeyForEnvelope(tenantId, env, (k) =>
      openEnvelope(k.key, tenantId, k.id, ft, env).toString('utf8'),
    );
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof KeyringError && e.code === 'KEY_NOT_FOUND') throw new HttpError(409, 'legacy_ciphertext', LEGACY);
    if (e instanceof KeyringError && e.code === 'TENANT_MISMATCH')
      throw new HttpError(403, 'forbidden', '이 조직의 값이 아닙니다.');
    throw new HttpError(500, 'decrypt_failed', '민감 값을 열지 못했습니다.');
  }
}

/**
 * K7 전체값 열람 게이트. 순서: 권한 → 본인 고객 → 세션(state=active·기기 바인딩, B1) → TOTP 5분(mfa_stale).
 * 세션 검사는 지금 auth_session.state·device_key_id 를 본다. 소지 증명 바인딩(SE-07)이 들어오면 active 가 곧 증명 완료다.
 */
export async function assertFullView(deps: Deps, req: FastifyRequest, ownerUserId: string): Promise<void> {
  const a = req.auth!;
  const t = req.tenant!;
  const d = authorizeRole({ role: t.role, permission: 'customer.sensitive.read', mfaFresh: true });
  if (!d.allowed || ownerUserId !== a.sub)
    throw new HttpError(403, 'full_view_forbidden', '담당 설계사 본인만 전체값을 볼 수 있습니다.');
  const s = await deps.db.tenant({ tenantId: t.tenantId, userId: a.sub, role: t.role }, async (tx) =>
    rowsOf<{ state: string; device: string | null }>(
      await tx.execute(sql`select state, device_key_id as device from app.auth_session
                            where id = ${a.sid} and revoked_at is null and expires_at > now() and absolute_expires_at > now()`),
    ),
  );
  if (!s[0] || s[0].state !== 'active' || !s[0].device || !a.dev || s[0].device.toLowerCase() !== a.dev.toLowerCase())
    throw new HttpError(403, 'device_required', '등록한 기기에서 로그인한 뒤 볼 수 있습니다.');
  if (!isMfaFresh(a.mfa_at, (deps.now ?? Date.now)()))
    throw new HttpError(403, 'mfa_stale', '2단계 인증을 다시 확인해 주세요(5분).');
}

/** 전체값 열람 감사(값 없음): 누가·엔티티·항목 종류 */
export function auditFullView(
  tx: Tx,
  req: FastifyRequest,
  entityType: string,
  entityId: string,
  fields: EncFieldType[],
) {
  return audit(tx, req, {
    action: 'sensitive_full_view',
    tenantId: req.tenant!.tenantId,
    actorId: req.auth!.sub,
    entityType,
    entityId,
    meta: { fields: fields.join(',') },
  });
}

/**
 * 청구 민감 템플릿 값 마스킹(기본 응답). 주민번호 모양(13자리)은 앞6-뒤1******(뒤 6자리를 가린다, D-057 ⑧),
 * 그 밖의 숫자 8자리 이상(계좌 등)은 끝 4자리만, 나머지는 가린다.
 */
export function maskValue(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v);
  const digits = s.replace(/\D/g, '');
  const onlyDigits = digits.length === s.replace(/[\s-]/g, '').length;
  if (onlyDigits && digits.length === 13) return maskRrn(digits.slice(0, 6), digits.slice(6, 7));
  if (onlyDigits && digits.length >= 8) return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
  return '***';
}
