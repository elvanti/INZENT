import {
  SAMPLE_COVERAGE_MASTER,
  analyzeCoverage,
  contractsToCoveragePolicies,
  parseAndNormalizePolicy,
  type CoverageAnalysisRow,
  type InsuranceContract,
  type InsurancePolicy,
} from '@inzent/shared';

// 주민번호 패턴(6자리-7자리)을 앞6+뒤1 만 남기고 가린다.
export const maskRrn = (s: string) => s.replace(/(\d{6})[-\s]?([1-8])\d{6}/g, '$1-$2******');

// 입력 미리보기용: 뒷자리 7자리를 모두 가린다(분석에는 원문을 쓴다).
export const maskRrnFull = (s: string) => s.replace(/(\d{6})[-\s]?[1-8]\d{6}/g, '$1-*******');

// 화면 시연용 가짜 증권(상품명·번호는 지어낸 값).
export const SAMPLE_POLICY_TEXT = `KB손해보험
(무) KB 5.10.10 플러스 건강보험(세만기형)
증권번호 2023-8841290
정상 2023.04.12 ~ 2068.04.12
(매월납, 20년)
89,400원

일반상해후유장해 | 무배당 일반상해후유장해(3~100%) | 1억원 | 유지
암 진단비 | 무배당 일반암진단금Ⅱ(유사암제외) | 3,000만원 | 유지
항암치료비 | 갱신형 표적항암약물허가치료비 | 5,000만원 | 유지
질병수술비 | 무배당 질병수술비(백내장 및 대장용종 제외) | 50만원 | 유지
골절진단비 | 무배당 골절진단비(치아파절제외) | 50만원 | 유지
배상책임 | 가족일상생활배상책임Ⅱ | 1억원 | 유지`;

export interface CoverageResult {
  /** 붙여 넣기는 한 건, 고객 조회 결과는 정상 계약 전부 */
  policies: InsurancePolicy[];
  warnings: string[];
  rows: CoverageAnalysisRow[];
}

export function runAnalysis(text: string, today: Date = new Date()): CoverageResult {
  const { policy, warnings } = parseAndNormalizePolicy(text, {
    customerId: 'local',
    master: SAMPLE_COVERAGE_MASTER,
    today,
  });
  return { policies: [policy], warnings, rows: analyzeCoverage([policy], SAMPLE_COVERAGE_MASTER) };
}

/** 고객 링크 조회(내보험다보여) 계약으로 분석. 살아 있고 본인이 피보험자인 계약·특약만 합산한다 */
export function runAnalysisFromContracts(
  contracts: readonly InsuranceContract[],
  customerId: string,
  today: Date = new Date(),
): CoverageResult {
  const policies = contractsToCoveragePolicies(contracts, { customerId, master: SAMPLE_COVERAGE_MASTER, today });
  return { policies, warnings: [], rows: analyzeCoverage(policies, SAMPLE_COVERAGE_MASTER) };
}

/** 고객 상세 [가입내역]에 저장한 증권(app.policy)에서 보장분석에 쓰는 칸만 */
export interface SavedPolicyLike {
  insurerName?: string | null;
  productName: string;
  policyNumber?: string | null;
  premiumKrw: number | null;
  contractDate: string | null;
  paymentTermText?: string | null;
  contractStatus: 'existing' | 'planned' | 'new';
  /** 0078: 유지·실효·해지 */
  keepStatus: 'in_force' | 'lapsed' | 'terminated';
  riders?: { name: string; category: string | null; amountKrw: number | null }[] | null;
}

const sameName = (a: string) => a.replace(/\s+/g, '').replace(/^\(무\)|무배당/g, '');

/**
 * [가입내역] 보장분석(2026-12-11 사용자 요청: 보장분석 탭을 없애고 가입내역 안에서): 고객 링크 조회 계약 + 저장한 증권 카드.
 * 저장한 카드는 특약이 있고 유지 중인 기존 보험·신규 계약만 넣는다(신규 제안·실효·해지·특약 없는 손 입력은 뺀다).
 * 같은 상품이 링크 조회에도 있으면 저장 카드는 빼서 두 번 더하지 않는다.
 */
export function coverageContracts(
  linked: readonly InsuranceContract[] | null,
  saved: readonly SavedPolicyLike[],
  today: string,
): InsuranceContract[] {
  const linkedNames = new Set((linked ?? []).filter((c) => c.active).map((c) => sameName(c.productName)));
  const fromSaved = saved
    .filter(
      (p) =>
        p.contractStatus !== 'planned' &&
        p.keepStatus === 'in_force' &&
        p.riders?.length &&
        !linkedNames.has(sameName(p.productName)),
    )
    .map((p): InsuranceContract => ({
      kind: 'flat',
      insurerName: p.insurerName ?? '',
      productName: p.productName,
      policyNumber: p.policyNumber ?? '',
      contractor: null,
      status: '유지',
      active: true,
      startDate: p.contractDate ?? today,
      endDate: null,
      premium: p.premiumKrw,
      paymentCycle: p.premiumKrw === null ? null : '월납',
      paymentPeriod: p.paymentTermText ?? null,
      monthlyPremium: p.premiumKrw,
      renewal: false,
      insuredIsSelf: true,
      riders: p.riders!.map((r) => ({
        name: r.name,
        amount: r.amountKrw ?? 0,
        type: r.category ?? '',
        status: '유지',
        insured: '',
        isSelf: true,
      })),
    }));
  return [...(linked ?? []), ...fromSaved];
}
