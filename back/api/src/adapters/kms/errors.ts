// KEK 공급자 오류. 메시지에는 연산과 이유 코드만 둔다(키·래핑본·문맥 값·SDK 원문 메시지는 넣지 않는다).
export type KekErrorCode =
  'KEK_BAD_KEY' | 'KEK_MALFORMED' | 'KEK_UNWRAP_FAILED' | 'KEK_GENERATE_FAILED' | 'KEK_TIMEOUT';

export class KekError extends Error {
  override name = 'KekError';
  constructor(
    readonly code: KekErrorCode,
    /** SDK 오류 이름(예: InvalidCiphertextException). 값은 들어 있지 않다 */
    readonly reason?: string,
  ) {
    super(reason ? `${code} (${reason})` : code);
  }
}
