// 화면에서 쓰는 엔진 도우미. 엔진 본체는 packages/shared/src/coverage-analysis 에 있다.
import {
  calculatePolicyPayments as calculateAt,
  createCoverageMatcher,
  parseAndNormalizePolicy,
  type CoverageMasterItem,
  type CoverageMatcher,
  type InsurancePolicy,
  type RawParsedPolicy,
} from '@bozone/shared';

/** 화면용 id. */
export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

// 마스터 배열이 바뀌지 않는 동안에는 대조기를 다시 만들지 않는다.
const matchers = new WeakMap<readonly CoverageMasterItem[], CoverageMatcher>();
function matcherFor(master: readonly CoverageMasterItem[]): CoverageMatcher {
  let m = matchers.get(master);
  if (!m) {
    m = createCoverageMatcher(master);
    matchers.set(master, m);
  }
  return m;
}

/** 특약 하나를 마스터와 대조. */
export function matchRider(rawCategory: string, rawRiderName: string, master: readonly CoverageMasterItem[]) {
  return matcherFor(master).match(rawCategory, rawRiderName);
}

/** 오늘 기준 납입금 계산. */
export function calculatePolicyPayments(startDate: string, paymentYears: number, monthlyPremium: number) {
  return calculateAt(startDate, paymentYears, monthlyPremium, new Date());
}

export interface PipelinePreviewBundle {
  stage1Raw: RawParsedPolicy;
  stage3Normalized: InsurancePolicy;
  /** 찾지 못해 가정한 값, 무시한 원문 상태, 미분류 특약 수. */
  warnings: string[];
}

/** 원문 → 1단계 분해 → 3단계 정규화. 빈 원문이면 throw. */
export function runThreeStagePipeline(
  rawText: string,
  customerId: string,
  master: readonly CoverageMasterItem[],
): PipelinePreviewBundle {
  const r = parseAndNormalizePolicy(rawText, {
    customerId,
    master: matcherFor(master),
    today: new Date(),
    newId: (kind) => generateId(kind),
  });
  return { stage1Raw: r.raw, stage3Normalized: r.policy, warnings: r.warnings };
}
