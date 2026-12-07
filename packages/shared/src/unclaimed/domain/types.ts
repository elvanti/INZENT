// 미청구 보험금 판정 엔진의 입력·출력 모양. 설계: docs/superpowers/specs/2026-12-07-unclaimed-finder-engine-design.md §5.2~5.3
import type { SilsonGeneration, SilsonGrade } from '../../silson/index.js';

export interface UnclaimedInput {
  today: string; // YYYY-MM-DD
  visits: MedicalVisit[];
  procedures: MedicalProcedure[];
  policies: UnclaimedPolicy[]; // 피보험자가 이 고객인 계약만 넣는다(호출자 책임)
  payments: PaidRecord[] | null; // null = 지급 내역을 받지 못함
  priorClaims: PriorClaim[]; // INZENT 청구 + 설계사 '받음' 표시
  dismissedKeys: readonly string[]; // 설계사가 '대상 아님'으로 뺀 후보 key
}

export interface MedicalVisit {
  id: string;
  date: string; // 진료(입원 시작)일
  provider: string;
  providerGrade: SilsonGrade | null; // 모르면 null
  careType: 'inpatient' | 'outpatient' | 'pharmacy';
  days: number; // 입원이면 입원일수
  kcd: string | null;
  diseaseName: string;
  medicine: '양방' | '한방' | '';
  totalCost: number | null;
  coveredSelfPay: number | null; // 급여 본인부담. 심평원 PDF엔 없음 → null
  nonCoveredSelfPay: number | null; // 비급여. 건보·심평원 자료엔 없음 → null
  source: 'hira_pdf' | 'nhis' | 'hira' | 'manual';
}

export interface MedicalProcedure {
  date: string;
  provider: string;
  name: string;
  level: 'surgery' | 'check'; // classifySurgery 결과
}

export interface UnclaimedPolicy {
  policyId: string;
  insurerName: string; // 대조용. 정규화 이름
  productName: string;
  startDate: string;
  endDate: string | null; // 해지·만기일. 모르면 null
  silsonGeneration: SilsonGeneration | null; // null이면 계약일로 추정
  riders: { riderId: string; standardCode: string; riderName: string; amount: number }[];
}

/** 2단계 응답 모양이 정해지면 어댑터가 맞춘다. */
export interface PaidRecord {
  insurerName: string;
  accidentDate: string | null; // 사고·진료일
  paidDate: string | null;
  amount: number | null;
  description: string;
}

export interface PriorClaim {
  insurerName: string;
  policyId: string | null;
  from: string;
  to: string; // 청구가 다룬 진료 기간
  source: 'inzent' | 'agent_marked';
}

export interface UnclaimedResult {
  candidates: UnclaimedCandidate[]; // 정렬: 기한 임박 → 예상 금액 큰 순
  excluded: ExcludedCandidate[]; // 뺀 이유. 설계사가 펼쳐 봄
  notEvaluated: { policyId: string; riderId: string; riderName: string; reason: string }[];
  paymentCheck: 'checked' | 'unavailable'; // unavailable 이면 화면에 "지급 내역 미확인" 표시
  dataRange: { from: string | null; to: string | null };
  totals: { claimable: number; confirmClaim: number; needsCheck: number }; // 예상 금액 합(금액 있는 것만)
}

/**
 * claimable: 받을 조건을 채우고 지급 내역 대조까지 마침(지급 내역을 받은 실손만).
 * confirm_claim: 받을 조건은 채웠으나 이미 받았는지 조회할 수 없음(정액 특약 전부, 지급 내역 없는 실손).
 *   CODEF 는 정액 지급 내역을 주지 않아, 설계사가 고객·보험사에 청구 여부를 확인한 뒤 청구한다.
 * needs_check: 약관·자료상 받을 수 있는지부터 확인할 것이 있음.
 */
export type UnclaimedTier = 'claimable' | 'confirm_claim' | 'needs_check';

export interface UnclaimedCandidate {
  key: string; // 안정 키: policyId|standardCode|사건일|기관(정액은 |riderId 추가). dismiss·저장에 쓴다
  tier: UnclaimedTier;
  policyId: string;
  riderId: string;
  standardCode: string;
  label: string;
  event: {
    date: string;
    endDate: string; // 단일일 사건은 date 와 같다. 입원·묶음 외래는 마지막 날
    provider: string;
    kcd: string | null;
    diseaseName: string;
    careType: string;
    days: number;
    visitIds: string[];
  };
  estimate: { amount: number | null; formula: string };
  deadline: string; // 사건일 + 3년
  daysLeft: number;
  urgent: boolean; // daysLeft ≤ 90
  reasons: string[]; // 근거
  checks: string[]; // 확인할 것(needs_check 이유, 필요한 서류)
}

export type ExcludeReason =
  | 'expired'
  | 'outside_contract'
  | 'waiting_period'
  | 'diagnosed_before_contract'
  | 'below_deductible'
  | 'already_claimed'
  | 'already_paid'
  | 'dismissed'
  | 'duplicate_silson'
  | 'no_amount'
  | 'rider_excluded_name' // 특약이 이름으로 빼는 수술(백내장 등)
  | 'no_rider'; // 실손은 있으나 그 원인(상해/질병) 담보가 없음

export interface ExcludedCandidate {
  key: string;
  policyId: string;
  standardCode: string;
  label: string;
  eventDate: string;
  provider: string;
  reason: ExcludeReason;
  detail: string;
}

export type EventKind = 'silson_visit' | 'diagnosis' | 'fracture' | 'burn' | 'surgery' | 'inpatient';

/** 진료·수술 자료를 규칙이 보는 사건 단위로 묶은 것(find.ts 내부 단계). */
export interface UnclaimedEvent {
  kind: EventKind;
  date: string;
  endDate: string;
  deadlineFrom: string; // 청구 기한(+3년)을 세는 날. 입원은 퇴원일, 진단은 진단일, 묶음 외래는 시효 안 첫 진료일
  provider: string;
  providerGrade: SilsonGrade | null;
  careType: 'inpatient' | 'outpatient';
  injury: boolean;
  kcd: string | null;
  diseaseName: string;
  days: number;
  visitIds: string[];
  coveredSelfPay: number | null;
  pharmacySelfPay: number | null;
  totalCost: number | null;
  visitCount: number;
  ruleGroup: string | null; // 진단 군 id
  confident: boolean;
  surgeryLevel: 'surgery' | 'check' | null;
  surgeryName: string | null;
  causeMixed: boolean; // 수술 날을 덮는 진료 상병이 질병·상해로 엇갈려 원인을 정하지 못함
}
