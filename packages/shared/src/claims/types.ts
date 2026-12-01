// 청구 흐름(상태 전이·청구내역·재청구·엑셀·일괄 전송) 엔진의 데이터 모양.
// 근거: plan/schema.md §3-5(app.claim·claim_target·claim_status_history), §5-1·§5-2(전이 규칙), plan/scope-draft.md F15·A03·A05·A07·A08.
// 시각은 ISO 문자열('YYYY-MM-DDTHH:mm' 이상), 날짜는 'YYYY-MM-DD'. '지금'은 항상 인자로 받는다.
import { CLAIM_STATUSES, TARGET_STATUSES } from '../codes.js';
import type { InsuranceLine } from '../templates/dsl.js';

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export type ClaimTargetStatus = (typeof TARGET_STATUSES)[number];

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  draft: '작성 중',
  awaiting_signature: '비대면 서명 대기',
  signed: '서명 완료',
  document_ready: '문서 준비',
  sending: '전송 중',
  sent: '청구 완료',
  partially_failed: '일부 실패',
  failed: '실패',
  canceled: '취소',
};

export const CLAIM_TARGET_STATUS_LABELS: Record<ClaimTargetStatus, string> = {
  pending: '대기',
  document_ready: '문서 준비',
  queued: '전송 예약',
  sending: '전송 중',
  delivered: '전달됨',
  failed: '실패',
  canceled: '취소',
};

export const CLAIM_LINE_LABELS: Record<InsuranceLine, string> = {
  non_life: '손해보험',
  life: '생명보험',
  pet: '펫보험',
  liability: '배상책임',
  dental: '치아보험',
  mutual: '공제',
  other: '기타',
};

/** 새로 고를 수 있는 업권(증권 보험 종류). 청구 작성의 공제·기타는 업권이 아니라 보험사 묶음(CLAIM_INSURER_GROUPS) — 보험사 자기 양식 업권으로 쓴다. 펫보험·배상책임은 2026-11-27 사용자 지시로 뺐다 — 기존 기록은 CLAIM_LINE_LABELS 로 계속 보인다(DB enum 은 forward-only 라 남김). */
export const SELECTABLE_LINES: readonly InsuranceLine[] = ['life', 'non_life', 'dental'];

/**
 * 청구 작성 보험 종류의 공제·기타(2026-11-27 사용자 구성안 1.4·1.5). 업권이 아니라 보험사 묶음이다:
 * 보험사를 고르면 그 보험사가 가진 자기 양식의 업권(line)으로 작성한다(공통 양식으로 합치지 않음).
 */
export const CLAIM_INSURER_GROUPS = {
  mutual: {
    label: '공제',
    insurers: [
      { code: 'thek_mutual', name: '한국교직원공제회', line: 'life' },
      { code: 'post_office', name: '우정사업본부', line: 'life' },
      { code: 'suhyup_mutual', name: '수협중앙회', line: 'life' },
      { code: 'shinhyup_mutual', name: '신협중앙회', line: 'life' },
      { code: 'mg_saemaeul', name: '새마을금고', line: 'life' },
      { code: 'yebyeol_general', name: '예별손해', line: 'non_life' },
    ],
  },
  other: {
    label: '기타',
    insurers: [
      { code: 'kyobo_lifeplanet', name: '교보라이프플래닛', line: 'life' },
      { code: 'shinhan_ez', name: '신한EZ손해', line: 'non_life' },
      { code: 'kakaopay_insurance', name: '카카오손해', line: 'non_life' },
    ],
  },
} as const satisfies Record<
  string,
  { label: string; insurers: readonly { code: string; name: string; line: InsuranceLine }[] }
>;
export type ClaimInsurerGroup = keyof typeof CLAIM_INSURER_GROUPS;

export type ClaimSignMode = 'in_person' | 'untact';
export type ClaimSource = 'planner' | 'reclaim' | 'untact_link' | 'webzine';
export type ClaimAccidentType = 'disease' | 'injury' | 'traffic';

export const CLAIM_ACCIDENT_TYPE_LABELS: Record<ClaimAccidentType, string> = {
  disease: '질병',
  injury: '상해',
  traffic: '교통사고',
};

/** 보험사별 전송 단위(app.claim_target). 한 청구에 1~3개. */
export interface ClaimTarget {
  /** 1~3 */
  seq: number;
  insurerId: number;
  /** 화면 표시용 보험사 이름 스냅샷. */
  insurerName: string;
  status: ClaimTargetStatus;
  isGroupInsurance?: boolean | undefined;
}

/**
 * 청구 한 건(app.claim 의 목록·상태에 필요한 칸). 템플릿 값·민감 암호문은 이 엔진이 다루지 않는다.
 * values(비민감 템플릿 값)는 재청구 복제를 위해 그대로 들고 다닌다.
 */
export interface ClaimRecord {
  id: string;
  tenantId: string;
  /** 담당 설계사. */
  ownerUserId: string;
  createdByUserId: string;
  /** 테넌트 안 표시 번호. */
  claimNo: number;
  line: InsuranceLine;
  templateId: string;
  status: ClaimStatus;
  signMode: ClaimSignMode;
  source: ClaimSource;
  reclaimOfId: string | null;
  insuredCustomerId: string | null;
  /** 목록 표시용 피보험자 이름 스냅샷. */
  insuredName: string;
  accidentType: ClaimAccidentType | null;
  /** 'YYYY-MM-DD' */
  accidentDate: string | null;
  values: Readonly<Record<string, unknown>>;
  targets: readonly ClaimTarget[];
  memo: string;
  /** 원 단위 정수. 없으면 null. */
  paidAmountKrw: number | null;
  /** 'YYYY-MM-DD' */
  paidAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
}

/** app.claim_status_history 한 줄. */
export interface ClaimStatusHistory {
  claimId: string;
  fromStatus: ClaimStatus | null;
  toStatus: ClaimStatus;
  actorUserId: string | null;
  /** 'planner'(앱) 또는 'crypto'(문서 생성 경로, DB 의 bz_crypto 에 해당). */
  actorKind: ClaimActorKind;
  reason: string;
  at: string;
}

export type ClaimActorKind = 'planner' | 'crypto';

export const CLAIM_MEMO_MAX = 4000;
/** 대상 보험사 상한(schema: seq BETWEEN 1 AND 3). */
export const CLAIM_TARGET_MAX = 3;
