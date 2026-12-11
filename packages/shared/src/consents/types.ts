// 동의·위임(F06) 엔진의 데이터 모양.
// 근거: plan/schema.md ref.consent_document·app.consent_record, plan/scope-draft.md F06·S07.
// 시각은 ISO 문자열('YYYY-MM-DDTHH:mm' 이상). '지금'은 항상 인자로 받는다.

export const CONSENT_TYPES = [
  'collect_use',
  'unique_id',
  'sensitive',
  'third_party',
  'claim_delegation',
  'planner_terms',
  'privacy_policy',
  'processing_entrustment',
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** 청구 전에 당사자(고객)마다 유효해야 하는 동의. scope F06 정의 [법률·보안 검토]. */
export const CUSTOMER_CONSENT_TYPES = [
  'collect_use',
  'unique_id',
  'sensitive',
  'third_party',
  'claim_delegation',
] as const satisfies readonly ConsentType[];

/** 설계사 가입 시 받는 동의(S07). 고객 청구 점검에는 쓰지 않는다. */
export const PLANNER_CONSENT_TYPES = [
  'planner_terms',
  'privacy_policy',
  'processing_entrustment',
] as const satisfies readonly ConsentType[];

export const CONSENT_TYPE_LABELS: Record<ConsentType, string> = {
  collect_use: '개인(신용)정보 수집·이용',
  unique_id: '고유식별정보 처리',
  sensitive: '민감정보 처리',
  third_party: '제3자 제공',
  claim_delegation: '보험금 청구 대리 위임',
  planner_terms: '서비스 이용약관',
  privacy_policy: '개인정보 처리방침',
  processing_entrustment: '개인정보 처리 위탁',
};

export const CONSENT_METHODS = ['in_person_signature', 'untact_link', 'paper_upload'] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];

export const CONSENT_METHOD_LABELS: Record<ConsentMethod, string> = {
  in_person_signature: '대면 서명',
  untact_link: '비대면 링크',
  paper_upload: '종이 동의서 업로드',
};

/** ref.consent_document 한 행(본문·해시는 엔진이 쓰지 않아 생략). */
export interface ConsentDocument {
  id: string;
  consentType: ConsentType;
  version: string;
  effectiveAt: string;
  retiredAt?: string | null;
  /** 이전 버전 동의로 충족되지 않는 개정(다시 동의받아야 함) */
  requiresReconsent?: boolean;
}

/** app.consent_record 한 행. */
export interface ConsentRecord {
  id: string;
  customerId: string;
  consentDocumentId: string;
  granted: boolean;
  method: ConsentMethod;
  signatureId?: string | null;
  evidenceFileId?: string | null;
  /** 비대면 링크 동의의 근거: 고객이 확인을 통과한 미청구 조회 링크(0051) */
  unclaimedRequestId?: string | null;
  collectedByUserId: string;
  grantedAt: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

export interface ConsentIssue {
  code: string;
  message: string;
}
