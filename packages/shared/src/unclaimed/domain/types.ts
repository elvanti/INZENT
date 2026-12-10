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
  /** 정상이 아닌 계약 상태(해지·실효 등). 해지일을 몰라 endDate 로 막지 못한다 — 화면이 따로 모아 확인을 묻는다 */
  status?: string;
  silsonGeneration: SilsonGeneration | null; // null이면 계약일로 추정
  /**
   * status: 정상이 아닌 보장 상태(소멸 등).
   * startDate·endDate: 담보마다 보장 기간이 따로 올 때(내보험다보여 실손). 있으면 계약 기간과 함께 이 기간도 본다
   */
  riders: {
    riderId: string;
    standardCode: string;
    riderName: string;
    amount: number;
    status?: string;
    startDate?: string;
    endDate?: string | null;
  }[];
}

/** 2단계 응답 모양이 정해지면 어댑터가 맞춘다. */
export interface PaidRecord {
  insurerName: string;
  accidentDate: string | null; // 사고·진료일. 지급 내역은 실손 지급뿐(CODEF 내보험다보여 실손형 지급내역)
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
  totals: { claimable: number; needsCheck: number }; // 예상 금액 합(금액 있는 것만). 실손 청구 가능 / 정액 확인 필요
}

/**
 * 화면은 실손(standardCode 'SILSON')과 정액을 따로 보여 준다.
 * 실손 — 지급 내역으로 청구 여부가 보이므로 claimable(청구 안 함)만 보여 준다. 지급이 있거나 확인할 것이 있거나
 *   지급 내역을 받지 못한 실손은 excluded 'silson_not_claimable'(이유는 detail)로 돌린다.
 * 정액 — CODEF 가 정액 지급 내역을 주지 않아 모두 needs_check(계약 기간 중 특약으로 받을 수 있는 사고가 있었음,
 *   이미 받았는지 확인 후 청구). 확인할 것이 있으면 checks 에 적는다.
 */
export type UnclaimedTier = 'claimable' | 'needs_check';

export interface UnclaimedCandidate {
  key: string; // 안정 키: policyId|standardCode|사건일|기관(공백 뺌)(정액은 |riderId, 실손 입원은 |inpatient 추가). dismiss·저장에 쓴다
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
  | 'below_deductible'
  | 'already_claimed'
  | 'already_paid'
  | 'dismissed'
  | 'duplicate_silson'
  | 'no_amount'
  | 'rider_excluded_name' // 특약이 이름으로 빼는 수술(백내장 등)
  | 'no_rider' // 실손은 있으나 그 원인(상해/질병) 담보가 없음
  | 'silson_not_claimable'; // 실손인데 청구 가능이 아님(같은 사고 지급 있음·확인할 것 있음·지급 내역 못 받음)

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
  splitBill: boolean; // 같은 날·같은 기관 입원 명세서가 여러 줄이라 합쳤는데 상병이나 입원일수가 엇갈림
}
