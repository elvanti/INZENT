// 본문 봉투(app.enc_blob), schema §1-1 바이트 레이아웃 그대로:
//   0 magic "BZ" | 2 fmt_version | 3 alg_id | 4 field_type_id | 5 dek_id(16) | 21 nonce(12) | 33 ciphertext | 끝 16 GCM tag
//   AAD = "bz1" | tenant_id(16) | dek_id(16) | field_type_id(1)
// 형식 병행(schema §1-2): 복호화는 아는 fmt_version·alg_id 를 모두 받고, 쓰기는 최신(현재 v1)만 만든다.
import { ascii, bytesToUuid, concat, copy, randomBytes, subtle, uuidToBytes, type Bytes } from './bytes.js';
import { dekState, MAX_ENCRYPTIONS_PER_DEK, type DataKey } from './data-key.js';
import { CryptoCoreError } from './errors.js';

export const ENVELOPE_FMT_V1 = 1;
export const ENVELOPE_ALG_AES256GCM = 1;
const MAGIC_0 = 0x42;
const MAGIC_1 = 0x5a;
const HEADER_LEN = 33;
const NONCE_LEN = 12;
const TAG_LEN = 16;

export interface EnvelopeContext {
  /** app.tenant.id */
  readonly tenantId: string;
  /** ref.enc_field_type.id (1~255) */
  readonly fieldTypeId: number;
}

export interface EnvelopeHeader {
  readonly fmtVersion: number;
  readonly algId: number;
  readonly fieldTypeId: number;
  readonly dekId: string;
}

function assertFieldType(id: number): void {
  if (!Number.isInteger(id) || id < 1 || id > 255) throw new CryptoCoreError('INVALID_INPUT');
}

const aad = (tenantId: string, dekId: string, fieldTypeId: number): Bytes =>
  concat(ascii('bz1'), uuidToBytes(tenantId), uuidToBytes(dekId), Uint8Array.of(fieldTypeId));

/** 헤더만 검사·해석한다(복호화 없음). API 서버의 봉투 헤더 검사(schema §4-1)에도 쓸 수 있다. */
export function readEnvelopeHeader(envelope: Uint8Array): EnvelopeHeader {
  if (envelope.length < 3 || envelope[0] !== MAGIC_0 || envelope[1] !== MAGIC_1) throw new CryptoCoreError('MALFORMED');
  const fmtVersion = envelope[2]!;
  if (fmtVersion !== ENVELOPE_FMT_V1) throw new CryptoCoreError('UNKNOWN_FMT_VERSION');
  if (envelope.length < HEADER_LEN + TAG_LEN) throw new CryptoCoreError('MALFORMED');
  const algId = envelope[3]!;
  if (algId !== ENVELOPE_ALG_AES256GCM) throw new CryptoCoreError('UNKNOWN_ALG_ID');
  return { fmtVersion, algId, fieldTypeId: envelope[4]!, dekId: bytesToUuid(envelope.subarray(5, 21)) };
}

/** 쓰기 배치 DEK 로 필드 하나를 암호화한다. DEK 당 MAX_ENCRYPTIONS_PER_DEK 회까지. */
export async function encryptField(dek: DataKey, ctx: EnvelopeContext, plaintext: Uint8Array): Promise<Bytes> {
  const state = dekState(dek);
  if (!state.writable) throw new CryptoCoreError('DEK_READ_ONLY');
  assertFieldType(ctx.fieldTypeId);
  if (state.uses >= MAX_ENCRYPTIONS_PER_DEK) throw new CryptoCoreError('DEK_USAGE_LIMIT');
  state.uses++;
  const nonce = randomBytes(NONCE_LEN);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: aad(ctx.tenantId, dek.id, ctx.fieldTypeId), tagLength: 128 },
    state.aes,
    copy(plaintext),
  );
  const header = concat(
    Uint8Array.of(MAGIC_0, MAGIC_1, ENVELOPE_FMT_V1, ENVELOPE_ALG_AES256GCM, ctx.fieldTypeId),
    uuidToBytes(dek.id),
    nonce,
  );
  return concat(header, new Uint8Array(ct));
}

/**
 * 봉투를 복호화한다. 헤더의 dek_id·field_type_id 가 dek.id·ctx.fieldTypeId 와 다르면 CONTEXT_MISMATCH,
 * AAD(tenant 포함) 또는 본문이 다르면 DECRYPT_FAILED.
 */
export async function decryptField(dek: DataKey, ctx: EnvelopeContext, envelope: Uint8Array): Promise<Bytes> {
  const state = dekState(dek);
  assertFieldType(ctx.fieldTypeId);
  const h = readEnvelopeHeader(envelope);
  if (h.dekId !== dek.id || h.fieldTypeId !== ctx.fieldTypeId) throw new CryptoCoreError('CONTEXT_MISMATCH');
  try {
    const pt = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: copy(envelope.subarray(21, HEADER_LEN)),
        additionalData: aad(ctx.tenantId, dek.id, ctx.fieldTypeId),
        tagLength: 128,
      },
      state.aes,
      copy(envelope.subarray(HEADER_LEN)),
    );
    return new Uint8Array(pt);
  } catch {
    throw new CryptoCoreError('DECRYPT_FAILED');
  }
}
