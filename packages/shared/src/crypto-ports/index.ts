// TASK-032 민감 필드 암호 포트. 근거: decisions D-024, schema §1-1(봉투)·§1-2(DEK 단위)·§3-2(data_key·data_key_wrap).
// 트랙 E(고객)·F(청구) 화면은 이 포트만 쓴다. 구현은 packages/crypto-core 에 있다(경계 R2: shared 는 내부 패키지에 의존하지 않는다).
//   - 테스트·PoC: crypto-core `createMemoryKeystore()` + `createFieldCrypto()` (진짜 암호, 개인키는 메모리에만)
//   - 실서비스: TASK-031 브라우저 키스토어(IndexedDB) + 같은 `createFieldCrypto()`
// 키스토어만 바뀌고 이 포트를 쓰는 호출부는 바뀌지 않는다.
//
// 바이트로 주고받는다(문자열 인코딩은 호출자 몫). 평문은 서버로 보내지 않는다: 서버로 가는 것은 봉투·래핑 행뿐이다.

/** ref.enc_field_type (schema §3-1). 봉투 4번째 바이트와 AAD 에 들어가는 id. 값을 바꾸면 기존 암호문을 못 푼다. */
export const ENC_FIELD_TYPE_IDS = {
  rrn: 1,
  bank_account: 2,
  id_card: 3,
  medical_note: 4,
  claim_values: 5,
  signature_stroke: 6,
  file: 7,
} as const;
export type EncFieldType = keyof typeof ENC_FIELD_TYPE_IDS;
export const ENC_FIELD_TYPES = Object.keys(ENC_FIELD_TYPE_IDS) as EncFieldType[];

/**
 * 구현이 던지는 오류의 `code` 값(구현은 `code` 필드가 있는 Error 를 던진다). 메시지에는 평문·키·입력값이 들어가지 않는다.
 * crypto-core `CRYPTO_ERROR_CODES` 와 같은 목록이어야 한다(crypto-core 테스트가 대조).
 */
export const FIELD_CRYPTO_ERROR_CODES = [
  'UNKNOWN_ALG',
  'UNKNOWN_ALG_ID',
  'UNKNOWN_FMT_VERSION',
  'MALFORMED',
  'INVALID_INPUT',
  'CONTEXT_MISMATCH',
  'DECRYPT_FAILED',
  'UNWRAP_FAILED',
  'DEK_READ_ONLY',
  'DEK_USAGE_LIMIT',
  'DEK_DISPOSED',
  'PRIVATE_KEY_EXTRACTABLE',
] as const;
export type FieldCryptoErrorCode = (typeof FIELD_CRYPTO_ERROR_CODES)[number];

/** DEK 를 받을 기기 = app.device_key 행(현재 세대 active 기기). */
export interface DeviceRecipient {
  /** app.device_key.id */
  readonly deviceKeyId: string;
  /** app.device_key.alg (예 'hpke-p256-sha256-aes256gcm') */
  readonly alg: string;
  /** app.device_key.public_key (P-256 비압축 raw 65B) */
  readonly publicKey: Uint8Array;
}

/** app.data_key_wrap 행(recipient='device'). */
export interface DataKeyWrapRow {
  readonly dataKeyId: string;
  readonly deviceKeyId: string;
  readonly alg: string;
  readonly enc: Uint8Array;
  readonly wrappedDek: Uint8Array;
}

export interface FieldToEncrypt {
  readonly fieldType: EncFieldType;
  readonly plaintext: Uint8Array;
}

export interface EncryptFieldsInput {
  readonly tenantId: string;
  /** 소유자의 현재 세대 active 기기 전부(schema §3-2 쓰기 규칙). 이 기기 자신이 빠져 있어도 그대로 따른다. 1대 이상. */
  readonly recipients: readonly DeviceRecipient[];
  /** 쓰기 배치 1회의 필드들(D-013: 배치당 DEK 1개). */
  readonly fields: readonly FieldToEncrypt[];
}

/** 서버에 한 트랜잭션으로 제출하는 묶음(schema §4-1 v0.5): data_key 1행 + data_key_wrap N행 + 봉투들. */
export interface EncryptedFields {
  /** app.data_key.id. 모든 봉투 헤더의 dek_id 와 같다. */
  readonly dataKeyId: string;
  /** recipients 순서와 같다. */
  readonly wraps: readonly DataKeyWrapRow[];
  /** fields 순서와 같은 app.enc_blob 봉투(schema §1-1). */
  readonly envelopes: readonly Uint8Array[];
}

export interface DecryptFieldInput {
  readonly tenantId: string;
  /** 이 칸에 저장되어 있어야 할 필드 유형. 봉투 헤더와 다르면 CONTEXT_MISMATCH(다른 칸 암호문 바꿔치기 방지). */
  readonly fieldType: EncFieldType;
  readonly envelope: Uint8Array;
  /** 이 기기 앞으로 래핑된 data_key_wrap 행(서버가 봉투 dek_id 로 찾아 준 것). */
  readonly wrap: DataKeyWrapRow;
}

export interface RewrapDekInput {
  readonly tenantId: string;
  /** 이 기기 앞으로 래핑된 행. */
  readonly wrap: DataKeyWrapRow;
  /** 새로 승인할 기기(기기 추가, TASK-038). */
  readonly recipient: DeviceRecipient;
}

export interface FieldCryptoPort {
  /** 이 기기의 app.device_key 정보(서버 등록·래핑 행 조회용). 개인키는 나오지 않는다. */
  device(): Promise<DeviceRecipient>;
  /** 새 DEK 하나로 필드들을 암호화하고 recipients 마다 래핑한다. DEK 는 끝나면 폐기한다. */
  encryptFields(input: EncryptFieldsInput): Promise<EncryptedFields>;
  /** 이 기기 래핑본으로 DEK 를 풀어 봉투 하나를 복호화한다. */
  decryptField(input: DecryptFieldInput): Promise<Uint8Array>;
  /** 이 기기 래핑본을 풀어 새 기기 앞으로 다시 래핑한다. 본문 봉투는 바뀌지 않는다. */
  rewrapDek(input: RewrapDekInput): Promise<DataKeyWrapRow>;
}
