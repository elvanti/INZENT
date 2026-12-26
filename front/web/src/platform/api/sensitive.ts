// 민감 응답 엔드포인트는 캐시를 즉시 버린다: keepUnusedDataFor: 0(D-015의 gcTime: 0 대체, ARCHITECTURE.md §5).
// feature 로드 여부와 무관하게 적용되도록 한 곳에 모으고, state/store.ts가 import한다(store 없이는 API를 쓸 수 없다).
// 새 민감 응답 엔드포인트(고객·청구·계약·동의·서명·첨부·파일 키, 기기 등록 재래핑본·등록 상태)는 여기에 추가한다. 주입 엔드포인트(listClaimsPage)는 정의에 직접 쓴다.
import { generatedApi } from './generated';

export const SENSITIVE_ENDPOINTS = [
  'listCustomers',
  // 고객 목록 요약: 이름·연락처에 조회 상태·다음 상담·진행 중 청구
  'listCustomerOverview',
  'getCustomer',
  'getCustomerSensitive',
  // 고객 계좌: 목록(계좌번호·예금주 평문, 0054), 옛 계좌 봉투
  'listCustomerAccounts',
  'getCustomerAccountSensitive',
  // 서버 암호화 경로(SE-06): 마스킹·전체값 보기
  'getCustomerSensitiveView',
  'listPolicies',
  'listRelations',
  'customerConsents',
  'listClaims',
  'listUrgentClaims',
  // 청구내역 엑셀(이름은 가렸어도 청구 목록이다)
  'exportClaims',
  'getClaim',
  'getClaimSensitiveValues',
  'getClaimSensitiveView',
  // 전송 현황: 수신 번호·자유 메모(D6에서 누락 발견, test/features/sensitive-cache-coverage.test.ts)
  'getClaimDelivery',
  'listAttachments',
  'listSignatures',
  'listSigningLinks',
  // 미청구 조회 링크 상태·제출 파일 id, 결정 묶음 파일 참조(고객 단위)
  'listUnclaimedLinks',
  'getUnclaimedDecisions',
  'listClaimParties',
  'prefillClaimParties',
  'getFileKey',
  'getSignatureStroke',
  'downloadFileContent',
  // 기기 추가(D-053 T1-3): 승인 기기 앞 래핑본 페이지, 등록 상태·진행(R39a 재검토 Info-R2)
  'listEnrollmentRewrap',
  'getDeviceEnrollment',
  // 기기 추가 재개(D-053 T1-4 M2): 승인 기기 공개키로 봉인한 소지 증명 challenge·새 기기 공개키
  'getEnrollmentChallenge',
  // 상담 기록·일정 재료(0075): 고객 이름·연락처·생년월일·상담 메모
  'listConsultations',
  'getScheduleSources',
  // 실적 계약에 고객 번호와 상품 이름이 들어 있다.
  'getPerformanceSources',
] as const satisfies readonly (keyof typeof generatedApi.endpoints)[];

generatedApi.enhanceEndpoints({
  endpoints: Object.fromEntries(SENSITIVE_ENDPOINTS.map((n) => [n, { keepUnusedDataFor: 0 }])) as Record<
    (typeof SENSITIVE_ENDPOINTS)[number],
    { keepUnusedDataFor: 0 }
  >,
});
