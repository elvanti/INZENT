// 이 패키지가 던지는 유일한 오류 형식. 메시지는 코드별 고정 문구이며 입력값·평문·키 재료를 담지 않는다.
// 하위 오류(WebCrypto, @hpke/core)는 cause 로도 붙이지 않는다(로그에 섞여 나가지 않도록).
export const CRYPTO_ERROR_CODES = [
  'UNKNOWN_ALG', // 래핑 스위트 문자열(device_key.alg, data_key_wrap.alg)을 모른다
  'UNKNOWN_ALG_ID', // 본문 봉투 alg_id 를 모른다
  'UNKNOWN_FMT_VERSION', // 본문 봉투 fmt_version 을 모른다
  'MALFORMED', // 봉투 길이·magic 이 맞지 않는다
  'INVALID_INPUT', // uuid·field_type_id·공개키 등 입력 형식 오류
  'CONTEXT_MISMATCH', // 봉투 헤더의 dek_id·field_type_id 가 호출자가 기대한 값과 다르다
  'DECRYPT_FAILED', // 본문 복호화 실패(키·AAD 불일치 또는 변조)
  'UNWRAP_FAILED', // DEK 언래핑 실패(기기 키·info·AAD 불일치 또는 변조)
  'DEK_READ_ONLY', // 언래핑한 DEK 로 새 암호화를 시도했다(DEK 는 쓰기 배치 1회용)
  'DEK_USAGE_LIMIT', // 쓰기 배치 DEK 재사용 상한 초과
  'DEK_DISPOSED', // disposeDataKey 로 폐기한 DEK 를 사용했다
  'PRIVATE_KEY_EXTRACTABLE', // 기기 개인키가 extractable 이다(D-024: extractable:false 만 허용)
] as const;
export type CryptoErrorCode = (typeof CRYPTO_ERROR_CODES)[number];

const MESSAGES: Record<CryptoErrorCode, string> = {
  UNKNOWN_ALG: 'unknown wrap alg',
  UNKNOWN_ALG_ID: 'unknown envelope alg_id',
  UNKNOWN_FMT_VERSION: 'unknown envelope fmt_version',
  MALFORMED: 'malformed envelope',
  INVALID_INPUT: 'invalid input',
  CONTEXT_MISMATCH: 'envelope context mismatch',
  DECRYPT_FAILED: 'decrypt failed',
  UNWRAP_FAILED: 'unwrap failed',
  DEK_READ_ONLY: 'data key is read-only',
  DEK_USAGE_LIMIT: 'data key usage limit reached',
  DEK_DISPOSED: 'data key disposed',
  PRIVATE_KEY_EXTRACTABLE: 'private key must be non-extractable',
};

export class CryptoCoreError extends Error {
  readonly code: CryptoErrorCode;
  constructor(code: CryptoErrorCode) {
    super(MESSAGES[code]);
    this.name = 'CryptoCoreError';
    this.code = code;
  }
}
