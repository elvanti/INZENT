import type { KekProvider, KeyProvider, Mailer, ObjectStore } from '@inzent/shared';
import type { DbRunner } from '../db.js';

export interface AuthDeps {
  db: DbRunner;
  /** access·mfa 토큰 서명 키(32바이트 이상) */
  jwtSecret: Uint8Array;
  /** 백업 코드 HMAC 페퍼 */
  pepper: Uint8Array;
  /** 기기 등록 코드 HMAC 페퍼(운영은 config가 필수로 검증). 없으면 pepper에서 파생(개발·테스트) */
  deviceCodePepper?: Uint8Array;
  keyProvider: KeyProvider;
  /** ref.kms_key_version.id (totp_secret 용도, active) */
  totpKmsKeyVersion: number;
  /** 테넌트 DEK KEK 공급자(D-060, SE-06). 없으면 민감 값 쓰기·열람이 503 kek_unavailable(개발·일부 테스트) */
  kek?: KekProvider;
  mailer: Mailer;
  /** 암호문 파일 저장소(S3/MinIO 어댑터 전까지는 테스트·개발용 메모리 구현) */
  objectStore: ObjectStore;
  /** 보험사 원본 양식 PDF(양식 전용 버킷 또는 개발 폴더, 내용 해시로 찾기). 없으면 원본 양식 PDF 없음 */
  formPdf?: import('@inzent/server-core').FormPdfSource;
  /** 조직별 팩스 업체(팝빌, 조직 설정의 키). 없으면 팩스 자동 전송·설정이 꺼진다 */
  faxVendors?: import('@inzent/server-core').TenantFaxVendors;
  codef?: import('../adapters/codef/client.js').CodefClient;
  /** 소셜 로그인 업체(네이버·카카오·구글). 서버에 그 업체 키가 있는 것만 켜진다 */
  oauth?: Partial<
    Record<
      import('../adapters/oauth/providers.js').OAuthProviderId,
      import('../adapters/oauth/providers.js').OAuthProvider
    >
  >;
  /** 웹 푸시 발송(상담 일정 알림, 0080). 서버에 VAPID 키가 없으면 없다(알림 기능이 꺼진다) */
  push?: import('../adapters/web-push/sender.js').PushSender;
  /** 결제 없이 쿠폰을 채우게 하는가(테스트 충전·묶음 시험 결제). 개발·스테이징만 켠다(config couponTestChargeAllowed) */
  couponTestCharge?: boolean;
  /** 재설정 링크의 웹 주소(예: https://app.example.com) */
  webBaseUrl: string;
  /** refresh·logout(쿠키만으로 동작)의 Origin 허용 목록(CSRF, stack §7-1a) */
  allowedOrigins: readonly string[];
  /** 속도 제한 규칙 덮어쓰기(기본 RATE_RULES) */
  rateRules?: Partial<import('../rate-limit.js').RateRules>;
  /** 테스트용 시계 */
  now?: () => number;
}

export const ACCESS_TTL_SEC = 10 * 60;
export const MFA_PENDING_TTL_SEC = 5 * 60;
export const REFRESH_COOKIE = '__Host-rt';
export const REFRESH_MAX_AGE_SEC = 14 * 24 * 60 * 60;
export const PASSWORD_MIN = 12;
/** 소셜 로그인: 업체 화면에 머무를 수 있는 시간·가입 화면을 채운 뒤 가입을 마칠 시간 */
export const OAUTH_STATE_TTL_SEC = 10 * 60;
export const OAUTH_SIGNUP_TTL_SEC = 30 * 60;
export const OAUTH_COOKIE = '__Host-oauth';
