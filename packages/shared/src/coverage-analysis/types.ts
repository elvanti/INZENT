// 보장분석 엔진의 데이터 모양.
// 흐름: 증권 원문 텍스트 → (1) RawParsedPolicy → (2) 표준 보장 마스터와 대조 → (3) InsurancePolicy → 보장분석 행.
import { z } from 'zod';

/** 보험 계약 상태. 값은 화면에 그대로 쓰는 한글이다. */
export const PolicyStatus = {
  ACTIVE: '유지',
  TERMINATED: '해지',
  RECOMMENDED: '권유',
} as const;
export type PolicyStatus = (typeof PolicyStatus)[keyof typeof PolicyStatus];

export const RenewalType = {
  NON_RENEWAL: '비갱신',
  RENEWAL: '갱신형',
} as const;
export type RenewalType = (typeof RenewalType)[keyof typeof RenewalType];

export const DiagnosisStatus = {
  SUFFICIENT: '충분',
  INSUFFICIENT: '부족',
  UNSUBSCRIBED: '미가입',
} as const;
export type DiagnosisStatus = (typeof DiagnosisStatus)[keyof typeof DiagnosisStatus];

/**
 * 같은 표준 보장에 특약이 여러 개일 때 금액을 모으는 방법.
 * - SUM: 모두 더한다.
 * - MAX_PER_POLICY: 한 증권 안에서는 가장 큰 것 하나만, 증권끼리는 더한다(쪼개 적힌 통합암 등 중복 방지).
 */
export const CALC_METHODS = ['SUM', 'MAX_PER_POLICY'] as const;
export type CalcMethod = (typeof CALC_METHODS)[number];

export const UNCLASSIFIED_CODE = 'UNCLASSIFIED';
export const UNCLASSIFIED_GROUP = '미분류/기타';

/** (1단계) 원문에서 떼어 낸 특약 한 줄. 값은 원문 그대로다. */
export interface RawRider {
  rawCategory: string;
  rawRiderName: string;
  rawAmountText: string;
  /** 원문에 적힌 상태(유지·해지·정상·실효). 없으면 ''. */
  rawStatus: string;
}

/** (1단계) 원문에서 떼어 낸 증권. 찾지 못한 칸은 '' 이고 warnings 에 이유가 남는다. */
export interface RawParsedPolicy {
  rawInsurerName: string;
  rawProductName: string;
  rawPeriodText: string;
  rawPaymentTermText: string;
  rawMonthlyPremiumText: string;
  rawRiders: RawRider[];
  warnings: string[];
}

/** 표준 보장 마스터 항목 하나. 특약명을 이 항목으로 바꿔 부르는 규칙을 담는다. */
export const coverageMasterItemSchema = z.object({
  standardCode: z.string().regex(/^[A-Z][A-Z0-9_]*$/, '표준코드는 영문 대문자·숫자·_ 만 쓴다'),
  categoryGroup: z.string().min(1),
  standardName: z.string().min(1),
  /** 권장 보장금액(원). 0 이면 가입 여부만 본다. */
  recommendedAmount: z.number().int().nonnegative(),
  calcMethod: z.enum(CALC_METHODS),
  /** 낮을수록 먼저 검사한다. 좁은 규칙(복합 조건)일수록 낮게 둔다. */
  priority: z.number().int(),
  /** 하나라도 들어 있으면 후보(OR). */
  includeKeywords: z.array(z.string()),
  /** 모두 들어 있어야 후보(AND). */
  requiredAllKeywords: z.array(z.string()).optional(),
  /** 하나라도 들어 있으면 탈락. */
  excludeKeywords: z.array(z.string()),
  /** includeKeywords 로 못 찾았을 때 정규화된 문자열에 시험하는 정규식. */
  regexPattern: z.string().optional(),
  /** 1페이지 리포트의 핵심 항목. */
  isKeyReportItem: z.boolean().optional(),
});
export type CoverageMasterItem = z.infer<typeof coverageMasterItemSchema>;

/** (3단계) 마스터와 대조한 특약. */
export interface InsuranceRider {
  riderId: string;
  isMatched: boolean;
  /** 보장분석 합산에 넣는지. 미분류는 항상 false. */
  isIncludedInCalc: boolean;
  /** 설계사가 합산에서 뺀 특약. 마스터에서 코드가 빠졌다 돌아와도(미분류를 거쳐도) 계속 뺀다 */
  excludedByUser?: boolean;
  standardCode: string;
  categoryGroup: string;
  /** 매칭되면 마스터의 표준 보장명, 아니면 원문에서 (무)·무배당을 뗀 이름. */
  riderName: string;
  originalRawName: string;
  rawCategory?: string;
  /** 원 단위 정수. */
  coverageAmount: number;
  coverageDisplayText?: string;
  renewalType: RenewalType;
}

/** (3단계) 정규화가 끝난 고객 보험 한 건. */
export interface InsurancePolicy {
  policyId: string;
  customerId: string;
  status: PolicyStatus;
  renewalType: RenewalType;
  productName: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD 또는 '100세 만기' 같은 원문 표기 */
  endDate: string;
  paymentYears: number;
  monthlyPremium: number;
  paidAmount: number;
  remainingAmount: number;
  riders: InsuranceRider[];
}

/** 보장분석 표의 한 행(표준 보장 하나). */
export interface CoverageAnalysisRow {
  standardCode: string;
  categoryGroup: string;
  standardName: string;
  calcMethod: CalcMethod;
  recommendedAmount: number;
  /** '유지' 증권만 모은 금액. */
  currentAmount: number;
  /** '유지' + '권유' 증권을 모은 금액. */
  withRecommendedAmount: number;
  /** 권장 − 현재(0 미만이면 0). */
  shortageAmount: number;
  /** 현재 ÷ 권장 × 100(반올림). 권장이 0 이면 가입 시 100, 아니면 0. */
  achievementRate: number;
  withRecommendedRate: number;
  diagnosis: DiagnosisStatus;
  matchedRiderCount: number;
  isKeyReportItem?: boolean;
}
