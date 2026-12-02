// (3단계) RawParsedPolicy 를 마스터와 대조해 InsurancePolicy 로 바꾼다.
import { calculatePolicyPayments, normalizeDate, toLocalDateString } from './dates.js';
import { createCoverageMatcher, detectRenewalType, type CoverageMatcher } from './match.js';
import { formatKoreanWon, parseKoreanAmount } from './money.js';
import { parsePolicyText } from './parse.js';
import {
  PolicyStatus,
  RenewalType,
  UNCLASSIFIED_CODE,
  UNCLASSIFIED_GROUP,
  type CoverageMasterItem,
  type InsurancePolicy,
  type InsuranceRider,
  type RawParsedPolicy,
  type RawRider,
} from './types.js';

/** 원문에 없을 때 쓰는 값. 화면이 '가정한 값'임을 알릴 수 있도록 warnings 에 남긴다. */
export const DEFAULT_PAYMENT_YEARS = 20;
export const DEFAULT_END_DATE = '100세 만기';

export interface NormalizeOptions {
  customerId: string;
  /** 표준 보장 마스터 또는 미리 만든 대조기. */
  master: readonly CoverageMasterItem[] | CoverageMatcher;
  /** 납입금 계산 기준일. */
  today: Date;
  /** id 생성기. 기본은 crypto.randomUUID. */
  newId?: (kind: 'pol' | 'rid') => string;
}

export interface NormalizeResult {
  policy: InsurancePolicy;
  /** 1단계 경고 + 3단계에서 값을 가정했거나 원문 상태를 무시한 이유. */
  warnings: string[];
}

// shared 는 lib 에 DOM 을 넣지 않으므로 Web Crypto 타입을 직접 적는다(브라우저·Node 19+ 모두 있음).
const webCrypto = (globalThis as unknown as { crypto: { randomUUID(): string } }).crypto;
const defaultNewId = (kind: 'pol' | 'rid') => `${kind}_${webCrypto.randomUUID()}`;

const toMatcher = (m: NormalizeOptions['master']): CoverageMatcher =>
  Array.isArray(m) ? createCoverageMatcher(m) : (m as CoverageMatcher);

// '2020년 1월 1일' 처럼 일(日) 글자가 붙어도 범위로 읽는다
const DATE_SRC = String.raw`\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}(?:\s*일)?`;
const INACTIVE_RIDER_RE = /^(?:해지|실효|소멸)$/;
const RANGE_RE = new RegExp(`(${DATE_SRC})\\s*[~～-]\\s*(${DATE_SRC})`);
const SINGLE_RE = new RegExp(`(${DATE_SRC})`);

/** 원문 특약 이름에서 (무)·무배당 머리를 뗀다. */
export const cleanRiderName = (name: string) => name.replace(/^\s*(?:\(무\)|무배당)\s*/, '').trim();

/** 특약 하나를 마스터와 대조해 InsuranceRider 로. */
export function toInsuranceRider(
  raw: RawRider,
  matcher: CoverageMatcher,
  fallbackRenewal: RenewalType,
  riderId: string,
): InsuranceRider {
  const amount = parseKoreanAmount(raw.rawAmountText) ?? 0;
  const matched = matcher.match(raw.rawCategory, raw.rawRiderName);
  const common = {
    riderId,
    originalRawName: raw.rawRiderName,
    rawCategory: raw.rawCategory,
    coverageAmount: amount,
    coverageDisplayText: formatKoreanWon(amount),
    renewalType: detectRenewalType(raw.rawRiderName, fallbackRenewal),
  };
  if (matched) {
    return {
      ...common,
      isMatched: true,
      isIncludedInCalc: true,
      standardCode: matched.standardCode,
      categoryGroup: matched.categoryGroup,
      riderName: matched.standardName,
    };
  }
  return {
    ...common,
    isMatched: false,
    isIncludedInCalc: false,
    standardCode: UNCLASSIFIED_CODE,
    categoryGroup: UNCLASSIFIED_GROUP,
    riderName: cleanRiderName(raw.rawRiderName),
  };
}

/**
 * RawParsedPolicy → InsurancePolicy.
 * 계약 상태는 원문에 '해지'가 적혀 있어도 '유지'로 시작한다(설계사가 화면에서 고친다). 대신 warnings 에 알린다.
 */
export function normalizePolicy(raw: RawParsedPolicy, opts: NormalizeOptions): NormalizeResult {
  const matcher = toMatcher(opts.master);
  const newId = opts.newId ?? defaultNewId;
  const warnings = [...raw.warnings];

  let startDate: string | null = null;
  let endDate: string | null = null;
  const range = RANGE_RE.exec(raw.rawPeriodText);
  if (range) {
    startDate = normalizeDate(range[1] as string);
    endDate = normalizeDate(range[2] as string);
  } else {
    const single = SINGLE_RE.exec(raw.rawPeriodText);
    if (single) startDate = normalizeDate(single[1] as string);
    // 파서(PERIOD_RE)는 '~ 90세' 처럼 '만기' 없는 나이도 받는다 — 같은 꼴을 읽어 그 나이를 지킨다
    const age =
      /[~～-][^~～]*?(\d{2,3})\s*세/.exec(raw.rawPeriodText) ?? /(\d{2,3})\s*세\s*만기/.exec(raw.rawPeriodText);
    if (age) endDate = `${age[1]}세 만기`;
  }
  if (!startDate) {
    startDate = toLocalDateString(opts.today);
    if (raw.rawPeriodText) warnings.push(`가입일을 읽지 못해 오늘(${startDate})로 두었습니다.`);
    else warnings.push(`가입일을 오늘(${startDate})로 두었습니다.`);
  }
  if (!endDate) {
    endDate = DEFAULT_END_DATE;
    warnings.push(`만기를 '${DEFAULT_END_DATE}'로 두었습니다.`);
  }

  const years = /(\d{1,2})\s*년/.exec(raw.rawPaymentTermText) ?? /(\d{1,2})\s*년\s*납/.exec(raw.rawPeriodText);
  const paymentYears = years ? Math.max(1, Number(years[1])) : DEFAULT_PAYMENT_YEARS;
  if (!years) warnings.push(`납입기간을 ${DEFAULT_PAYMENT_YEARS}년으로 두었습니다.`);

  const monthlyPremium = parseKoreanAmount(raw.rawMonthlyPremiumText) ?? 0;
  if (raw.rawMonthlyPremiumText && monthlyPremium === 0) warnings.push('월 보험료를 숫자로 읽지 못했습니다.');

  const productRenewal = detectRenewalType(raw.rawProductName, RenewalType.NON_RENEWAL);
  const riders = raw.rawRiders.map((r) => toInsuranceRider(r, matcher, productRenewal, newId('rid')));
  // 특약이 모두 갱신형이고 상품명에 '비갱신'이 없으면 상품도 갱신형으로 본다.
  const renewalType =
    riders.length > 0 &&
    riders.every((r) => r.renewalType === RenewalType.RENEWAL) &&
    !raw.rawProductName.includes('비갱신')
      ? RenewalType.RENEWAL
      : productRenewal;

  if (/^\s*(?:해지|실효|소멸)/.test(raw.rawPeriodText)) {
    warnings.push(
      `원문에 계약 상태가 '${raw.rawPeriodText.trim().slice(0, 2)}'로 적혀 있습니다. 상태는 '유지'로 등록되니 확인해 주세요.`,
    );
  }
  // 특약도 증권과 같은 규칙: 원문 상태(해지·실효·소멸)는 그대로 합산하되 알린다(설계사가 화면에서 뺀다)
  const inactive = raw.rawRiders.filter((r) => INACTIVE_RIDER_RE.test(r.rawStatus.trim())).length;
  if (inactive > 0)
    warnings.push(
      `원문에 해지·실효·소멸로 적힌 특약 ${inactive}건이 보장 합산에 들어갑니다. 현재 보장이 아니면 빼 주세요.`,
    );
  const unmatched = riders.filter((r) => !r.isMatched).length;
  if (unmatched > 0)
    warnings.push(`특약 ${riders.length}건 중 ${unmatched}건은 표준 보장과 매칭되지 않아 보장분석에서 빠집니다.`);

  const { paidAmount, remainingAmount } = calculatePolicyPayments(startDate, paymentYears, monthlyPremium, opts.today);

  return {
    policy: {
      policyId: newId('pol'),
      customerId: opts.customerId,
      status: PolicyStatus.ACTIVE,
      renewalType,
      productName: raw.rawProductName || '미상 보험상품',
      startDate,
      endDate,
      paymentYears,
      monthlyPremium,
      paidAmount,
      remainingAmount,
      riders,
    },
    warnings,
  };
}

export interface ParseAndNormalizeResult extends NormalizeResult {
  raw: RawParsedPolicy;
}

/** 원문 텍스트 → (1단계) → (3단계)까지 한 번에. */
export function parseAndNormalizePolicy(rawText: string, opts: NormalizeOptions): ParseAndNormalizeResult {
  if (!rawText.trim()) throw new Error('보험 증권 복사 텍스트를 입력해 주세요.');
  const raw = parsePolicyText(rawText);
  return { raw, ...normalizePolicy(raw, opts) };
}

/**
 * 특약을 다른 표준 보장으로 바꿔 단다(설계사가 손으로 고칠 때). UNCLASSIFIED 또는 '' 이면 미분류로 돌린다.
 * 없는 코드면 그대로 돌려준다.
 */
export function reassignRider(
  rider: InsuranceRider,
  standardCode: string,
  master: readonly CoverageMasterItem[] | CoverageMatcher,
  overwriteRiderName = true,
): InsuranceRider {
  if (!standardCode || standardCode === UNCLASSIFIED_CODE) {
    return {
      ...rider,
      isMatched: false,
      isIncludedInCalc: false,
      standardCode: UNCLASSIFIED_CODE,
      categoryGroup: UNCLASSIFIED_GROUP,
      riderName: overwriteRiderName ? cleanRiderName(rider.originalRawName) : rider.riderName,
    };
  }
  const found = toMatcher(master).byCode(standardCode);
  if (!found) return rider;
  return {
    ...rider,
    isMatched: true,
    isIncludedInCalc: true,
    excludedByUser: undefined, // 손으로 다시 붙이면 합산에 넣는다 — 다음 다시 대조에서 예전 제외가 되살아나지 않게(rematch 는 자기 쪽에서 다시 붙인다)
    standardCode: found.standardCode,
    categoryGroup: found.categoryGroup,
    riderName: overwriteRiderName ? found.standardName : rider.riderName,
  };
}

export interface RematchOptions {
  /** true 면 미분류 특약만 다시 대조한다(키워드를 하나 더했을 때). */
  onlyUnmatched?: boolean;
}

/**
 * 마스터가 바뀐 뒤 기존 특약을 원문 이름으로 다시 대조한다. 금액·갱신 여부는 그대로 둔다.
 * - 새로 맞는 항목이 있으면 그 항목으로 바꾼다.
 * - 맞는 항목이 없어도 지금 붙어 있는 코드가 새 마스터에 남아 있으면(손으로 붙인 경우) 그대로 둔다.
 * - 설계사가 합산에서 뺀 특약(매칭됐지만 isIncludedInCalc=false)은 계속 뺀다.
 */
export function rematchPolicies(
  policies: readonly InsurancePolicy[],
  master: readonly CoverageMasterItem[] | CoverageMatcher,
  options: RematchOptions = {},
): InsurancePolicy[] {
  const matcher = toMatcher(master);
  return policies.map((p) => ({
    ...p,
    riders: p.riders.map((r) => {
      if (options.onlyUnmatched && r.isMatched) return r;
      // 미분류를 거치면 isMatched·isIncludedInCalc 만으로는 사용자 제외를 알 수 없어 표시를 따로 남긴다
      const userExcluded = r.excludedByUser === true || (r.isMatched && !r.isIncludedInCalc);
      const found = matcher.match(r.rawCategory ?? '', r.originalRawName || r.riderName);
      const next = found
        ? reassignRider(r, found.standardCode, matcher)
        : matcher.byCode(r.standardCode)
          ? reassignRider(r, r.standardCode, matcher, false)
          : reassignRider(r, UNCLASSIFIED_CODE, matcher);
      return userExcluded ? { ...next, isIncludedInCalc: false, excludedByUser: true } : next;
    }),
  }));
}
