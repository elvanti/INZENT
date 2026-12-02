import { describe, expect, it } from 'vitest';
import {
  COVERAGE_GROUPS,
  DiagnosisStatus,
  PolicyStatus,
  RenewalType,
  SAMPLE_COVERAGE_MASTER,
  UNCLASSIFIED_CODE,
  aggregateCoverage,
  analyzeCoverage,
  calculatePolicyPayments,
  countPaidMonths,
  createCoverageMatcher,
  detectRenewalType,
  formatExactWon,
  formatKoreanWon,
  isAmountText,
  normalizeDate,
  normalizeForMatch,
  parseAndNormalizePolicy,
  parseKoreanAmount,
  parsePolicyText,
  reassignRider,
  rematchPolicies,
  summarizePremiums,
  validateCoverageMaster,
  type CoverageMasterItem,
  type InsurancePolicy,
} from '../src/index.js';
import {
  SAMPLE_BLOCK_STYLE,
  SAMPLE_INSURER_ABOVE,
  SAMPLE_LINE_STYLE,
  SAMPLE_MIXED_GROUPS,
  SAMPLE_PIPE_SPLIT_CANCER,
} from './fixtures/coverage-samples.js';

const TODAY = new Date(2026, 10, 13);
let seq = 0;
const opts = { customerId: 'cust_1', master: SAMPLE_COVERAGE_MASTER, today: TODAY, newId: (k: string) => `${k}_${++seq}` };
const codes = (p: InsurancePolicy) => p.riders.map((r) => r.standardCode);

describe('금액', () => {
  it.each([
    ['1억원', 100_000_000],
    ['1억 2,000만원', 120_000_000],
    ['5,000만원', 50_000_000],
    ['2천만원', 20_000_000],
    ['1만9천원', 19_000],
    ['38140원', 38_140],
    ['89,400원', 89_400],
    ['1.5억', 150_000_000],
    ['15만원', 150_000],
    ['500만원(5종)', 5_000_000],
    ['만원', 10_000],
  ])('%s → %d', (text, won) => {
    expect(parseKoreanAmount(text)).toBe(won);
  });

  it('읽을 수 없으면 null', () => {
    expect(parseKoreanAmount('')).toBeNull();
    expect(parseKoreanAmount('가입금액')).toBeNull();
    expect(parseKoreanAmount('3만x원')).toBeNull();
  });

  it('보장금액 칸 판별: 단위 없는 맨숫자·날짜는 금액이 아니다', () => {
    expect(isAmountText('1만9천원')).toBe(true);
    expect(isAmountText('1억')).toBe(true);
    expect(isAmountText('2024')).toBe(false);
    expect(isAmountText('2024.02.23')).toBe(false);
    expect(isAmountText('해지')).toBe(false);
  });

  it('한글 표기', () => {
    expect(formatKoreanWon(120_000_000)).toBe('1억 2,000만원');
    expect(formatKoreanWon(19_000)).toBe('1만 9,000원');
    expect(formatKoreanWon(9_500)).toBe('9,500원');
    expect(formatKoreanWon(0)).toBe('0원');
    expect(formatKoreanWon(-50_000_000)).toBe('-5,000만원');
    expect(formatExactWon(38_140)).toBe('38,140원');
  });
});

describe('날짜와 납입금', () => {
  it('날짜 정리: 없는 날짜는 null', () => {
    expect(normalizeDate('해지2024.02.23')).toBe('2024-02-23');
    expect(normalizeDate('2024년 2월 3일')).toBe('2024-02-03');
    expect(normalizeDate('2023.02.29')).toBeNull();
    expect(normalizeDate('100세 만기')).toBeNull();
  });

  it('가입일에 첫 회, 이후 매달 같은 날 낸다', () => {
    expect(countPaidMonths('2026-11-13', TODAY)).toBe(1);
    expect(countPaidMonths('2026-10-14', TODAY)).toBe(1);
    expect(countPaidMonths('2026-10-13', TODAY)).toBe(2);
    expect(countPaidMonths('2026-12-01', TODAY)).toBe(0);
    expect(countPaidMonths('날짜 아님', TODAY)).toBe(0);
    // 31일 가입이면 30일까지인 달은 30일에 낸다.
    expect(countPaidMonths('2026-10-31', new Date(2026, 10, 30))).toBe(2);
  });

  it('낸 금액과 남은 금액, 납입이 끝나면 더 늘지 않는다', () => {
    expect(calculatePolicyPayments('2024-02-23', 20, 38_140, TODAY)).toEqual({
      paidMonths: 33,
      paidAmount: 33 * 38_140,
      remainingAmount: (240 - 33) * 38_140,
    });
    expect(calculatePolicyPayments('2000-01-01', 10, 10_000, TODAY)).toEqual({
      paidMonths: 120,
      paidAmount: 1_200_000,
      remainingAmount: 0,
    });
  });
});

describe('원문 분해(1단계)', () => {
  it('파이프 구분형: 상품·기간·납입·월보험료와 특약 9줄', () => {
    const raw = parsePolicyText(SAMPLE_PIPE_SPLIT_CANCER);
    expect(raw.rawProductName).toBe('(무) 내Mom대로 보장보험2401');
    expect(raw.rawPeriodText).toBe('해지2024.02.23 ~ 2095.02.23');
    expect(raw.rawPaymentTermText).toBe('(매월납, 20년)');
    expect(raw.rawMonthlyPremiumText).toBe('38140원');
    expect(raw.rawRiders).toHaveLength(9);
    expect(raw.rawRiders[8]).toEqual({
      rawCategory: '보험료납입지원',
      rawRiderName: '암진단보험료납입지원특약',
      rawAmountText: '1만9천원',
      rawStatus: '해지',
    });
    expect(raw.warnings).toEqual([]);
  });

  it('증권번호 두 줄 위의 보험사명을 상품명 앞에 붙인다', () => {
    const raw = parsePolicyText(SAMPLE_INSURER_ABOVE);
    expect(raw.rawInsurerName).toBe('KB손해보험');
    expect(raw.rawProductName).toBe('KB손해보험 (무) KB 5.10.10 플러스 건강보험(세만기형)');
    expect(raw.rawRiders).toHaveLength(8);
  });

  it('라벨 줄과 한 줄형 특약', () => {
    const raw = parsePolicyText(SAMPLE_LINE_STYLE);
    expect(raw.rawProductName).toBe('현대해상 (무) 퍼펙트플러스 종합보험2105');
    expect(raw.rawPaymentTermText).toBe('(20년납)');
    expect(raw.rawMonthlyPremiumText).toBe('118,500원');
    expect(raw.rawRiders.map((r) => [r.rawRiderName, r.rawAmountText, r.rawStatus])).toEqual([
      ['무배당 암진단특약Ⅱ(유사암제외)', '3,000만원', ''],
      ['(10년갱신) 뇌혈관질환진단담보', '1,000만원', '유지'],
      ['(무) 질병수술보장특약', '30만원', ''],
      ['가족일상생활중배상책임담보(갱신형)', '1억원', ''],
    ]);
  });

  it('여러 줄 블록형: 구분/이름/금액/상태', () => {
    const raw = parsePolicyText(SAMPLE_BLOCK_STYLE);
    expect(raw.rawRiders).toEqual([
      { rawCategory: '암 보장', rawRiderName: '일반암진단비(유사암제외)', rawAmountText: '2,000만원', rawStatus: '유지' },
      { rawCategory: '뇌·심장', rawRiderName: '급성심근경색증진단비', rawAmountText: '1,000만원', rawStatus: '해지' },
    ]);
  });

  it('찾지 못한 칸은 비우고 이유를 남긴다', () => {
    const raw = parsePolicyText('아무 내용 없는 메모');
    expect(raw.rawRiders).toEqual([]);
    expect(raw.rawPeriodText).toBe('');
    expect(raw.warnings).toContain('특약 줄을 하나도 찾지 못했습니다. 원문 모양을 확인해 주세요.');
  });
});

describe('마스터 대조(2단계)', () => {
  const matcher = createCoverageMatcher(SAMPLE_COVERAGE_MASTER);
  const code = (name: string, category = '') => matcher.match(category, name)?.standardCode ?? UNCLASSIFIED_CODE;

  it('샘플 마스터는 113개, 10개 그룹, 검사 문제 없음', () => {
    expect(SAMPLE_COVERAGE_MASTER).toHaveLength(113);
    expect(new Set(SAMPLE_COVERAGE_MASTER.map((m) => m.categoryGroup))).toEqual(new Set(COVERAGE_GROUPS));
    expect(validateCoverageMaster(SAMPLE_COVERAGE_MASTER).issues).toEqual([]);
  });

  it('잡음 제거', () => {
    expect(normalizeForMatch('갱신형 통합암진단비Ⅱ(유사암제외)')).toBe('통합암진단비(유사암제외)');
    expect(normalizeForMatch('(10년갱신) 뇌혈관 질환·진단')).toBe('뇌혈관질환진단');
  });

  it('좁은 규칙이 먼저: 1~5종 중 5종, 유사암 제외 통합암', () => {
    expect(code('무배당 질병 1~5종수술비(5종)')).toBe('SRG_09');
    expect(code('갱신형 통합암진단비(유사암제외)(전이암포함)')).toBe('CAN_03');
    expect(code('갱신형 유사암진단비(갑상선암/기타피부암)')).toBe('CAN_02');
  });

  it('보장이 아닌 특약은 매칭하지 않는다', () => {
    expect(code('암진단보험료납입지원특약')).toBe(UNCLASSIFIED_CODE);
    expect(code('보험료납입면제특약')).toBe(UNCLASSIFIED_CODE);
  });

  it('제외 키워드·필수 키워드·정규식', () => {
    const master: CoverageMasterItem[] = [
      { standardCode: 'A', categoryGroup: 'g', standardName: '정규식', recommendedAmount: 0, calcMethod: 'SUM', priority: 1, includeKeywords: [], excludeKeywords: ['제외어'], regexPattern: '(\\d+)대질병수술' },
      { standardCode: 'B', categoryGroup: 'g', standardName: '필수만', recommendedAmount: 0, calcMethod: 'SUM', priority: 2, includeKeywords: [], requiredAllKeywords: ['상해', '중환자실'], excludeKeywords: [] },
    ];
    const m = createCoverageMatcher(master);
    expect(m.match('', '119대질병수술비')?.standardCode).toBe('A');
    expect(m.match('', '119대질병수술비(제외어)')).toBeNull();
    expect(m.match('', '상해 중환자실 입원일당')?.standardCode).toBe('B');
    expect(m.match('', '질병 중환자실 입원일당')).toBeNull();
  });

  it('같은 priority 면 목록 순서', () => {
    const base = { categoryGroup: 'g', recommendedAmount: 0, calcMethod: 'SUM' as const, priority: 5, excludeKeywords: [] };
    const m = createCoverageMatcher([
      { ...base, standardCode: 'FIRST', standardName: '1', includeKeywords: ['암'] },
      { ...base, standardCode: 'SECOND', standardName: '2', includeKeywords: ['암'] },
    ]);
    expect(m.match('', '암진단비')?.standardCode).toBe('FIRST');
  });

  it('마스터 검사: 코드 중복, 정규식 오류, 빈 규칙, 모양 오류', () => {
    const ok = SAMPLE_COVERAGE_MASTER[0] as CoverageMasterItem;
    const { master, issues } = validateCoverageMaster([
      ok,
      { ...ok },
      { ...ok, standardCode: 'RX', regexPattern: '(' },
      { ...ok, standardCode: 'EMPTY', includeKeywords: [], requiredAllKeywords: [] },
      { ...ok, standardCode: 'neg', recommendedAmount: -1 },
    ]);
    expect(master.map((m) => m.standardCode)).toEqual([ok.standardCode, 'EMPTY']);
    expect(issues.map((i) => i.index)).toEqual([1, 2, 3, 4]);
    expect(validateCoverageMaster({}).issues).toHaveLength(1);
  });

  it('갱신 여부: 비갱신 표기가 먼저', () => {
    expect(detectRenewalType('일반암진단비(비갱신형)', RenewalType.RENEWAL)).toBe(RenewalType.NON_RENEWAL);
    expect(detectRenewalType('(10년갱신) 뇌혈관')).toBe(RenewalType.RENEWAL);
    expect(detectRenewalType('질병수술비', RenewalType.RENEWAL)).toBe(RenewalType.RENEWAL);
  });
});

describe('정규화(3단계)', () => {
  it('표준 이름으로 바꾸고 원문 이름은 남긴다', () => {
    const { policy, warnings } = parseAndNormalizePolicy(SAMPLE_PIPE_SPLIT_CANCER, opts);
    expect(policy.status).toBe(PolicyStatus.ACTIVE);
    expect(policy.startDate).toBe('2024-02-23');
    expect(policy.endDate).toBe('2095-02-23');
    expect(policy.paymentYears).toBe(20);
    expect(policy.monthlyPremium).toBe(38_140);
    expect(policy.paidAmount).toBe(33 * 38_140);
    expect(codes(policy)).toEqual([
      'CVA_01', 'HRT_01', 'CAN_03', 'CAN_03', 'CAN_03', 'CAN_02', 'SRG_09', 'HSP_11', UNCLASSIFIED_CODE,
    ]);
    const cancer = policy.riders[2]!;
    expect(cancer.riderName).toBe('통합암 진단비(유사암 제외)');
    expect(cancer.originalRawName).toBe('갱신형 통합암진단비(유사암제외)(특정소액암진단비)');
    expect(cancer.renewalType).toBe(RenewalType.RENEWAL);
    const support = policy.riders[8]!;
    expect(support).toMatchObject({ isMatched: false, isIncludedInCalc: false, riderName: '암진단보험료납입지원특약', coverageAmount: 19_000 });
    // 원문 '해지'는 상태에 반영하지 않고 경고로 알린다.
    expect(warnings[0]).toContain("'해지'");
    // 특약 원문 상태(해지)도 같은 규칙: 합산은 그대로, 경고로 알린다
    expect(warnings[1]).toBe('원문에 해지·실효·소멸로 적힌 특약 9건이 보장 합산에 들어갑니다. 현재 보장이 아니면 빼 주세요.');
    expect(warnings[2]).toBe('특약 9건 중 1건은 표준 보장과 매칭되지 않아 보장분석에서 빠집니다.');
  });

  it('원문 변형: 일(日)이 붙은 기간, 나이 만기, 따로 선 납입기간, 이름표 붙은 보험료가 블록형 특약 금액보다 먼저', () => {
    const a = parseAndNormalizePolicy('상품명: 상품\n가입기간 2020년 1월 1일 ~ 2040년 1월 1일\n20년납\n암진단비 | 1,000만원', opts);
    expect([a.policy.startDate, a.policy.endDate]).toEqual(['2020-01-01', '2040-01-01']);
    const b = parsePolicyText('상품명: 상품\n2020.01.01 ~ 100세 만기\n30년납\n암진단비 | 1,000만원');
    expect([b.rawPeriodText, b.rawPaymentTermText]).toEqual(['2020.01.01 ~ 100세 만기', '30년납']);
    expect(parseAndNormalizePolicy('상품명: 상품\n2020.01.01 ~ 100세 만기\n30년납\n암진단비 | 1,000만원', opts).policy.paymentYears).toBe(30);
    // '만기' 없는 나이 만기도 그 나이를 지킨다(기본값 100세로 바꾸지 않음)
    const age = parseAndNormalizePolicy('상품명: 상품\n2020.01.01 ~ 90세\n30년납\n암진단비 | 1,000만원', opts);
    expect(age.policy.endDate).toBe('90세 만기');
    expect(age.warnings.join(' ')).not.toContain('만기를');
    // 블록형: 이름표 없는 금액(특약)이 보험료로 잡히지 않고, 보험료와 같은 금액의 특약도 빠지지 않는다
    const c = parsePolicyText('상품명: 상품\n일반암진단비\n30000000원\n월납입보험료: 50000원\n응급실내원비\n50000원');
    expect(c.rawMonthlyPremiumText).toBe('50000원');
    expect(c.rawRiders.map((r) => [r.rawRiderName, r.rawAmountText])).toEqual([
      ['일반암진단비', '30000000원'],
      ['응급실내원비', '50000원'],
    ]);
  });

  it('갑상선암 항암약물치료비는 유사암 진단비가 아니라 항암 치료비', () => {
    const m = createCoverageMatcher(SAMPLE_COVERAGE_MASTER);
    expect(m.match('', '갑상선암 항암약물치료비')?.standardCode).toBe('CAN_08');
  });

  it('세 가지 다른 증권도 모두 매칭된다', () => {
    expect(codes(parseAndNormalizePolicy(SAMPLE_INSURER_ABOVE, opts).policy)).toEqual([
      'DIS_01', 'CAN_01', 'CAN_07', 'CAN_19', 'SRG_01', 'INJ_02', 'HSP_01', 'ETC_01',
    ]);
    expect(codes(parseAndNormalizePolicy(SAMPLE_MIXED_GROUPS, opts).policy)).toEqual([
      'SIL_01', 'SIL_02', 'SIL_03', 'SIL_05', 'CHR_07', 'ETC_03', 'DNT_02', 'DNT_01',
    ]);
    expect(codes(parseAndNormalizePolicy(SAMPLE_LINE_STYLE, opts).policy)).toEqual(['CAN_01', 'CVA_01', 'SRG_04', 'ETC_01']);
  });

  it('모든 특약이 갱신형이면 상품도 갱신형', () => {
    const { policy } = parseAndNormalizePolicy('갱신형 건강보험\n갱신형 암진단비 | 1,000만원\n갱신형 뇌졸중진단비 | 500만원', opts);
    expect(policy.renewalType).toBe(RenewalType.RENEWAL);
  });

  it('원문에 없는 값은 기본값으로 두고 알린다', () => {
    const { policy, warnings } = parseAndNormalizePolicy('암진단비 | 1,000만원', opts);
    expect(policy.startDate).toBe('2026-11-13');
    expect(policy.endDate).toBe('100세 만기');
    expect(policy.paymentYears).toBe(20);
    expect(policy.productName).toBe('미상 보험상품');
    expect(warnings).toEqual(
      expect.arrayContaining(['가입일을 오늘(2026-11-13)로 두었습니다.', "만기를 '100세 만기'로 두었습니다.", '납입기간을 20년으로 두었습니다.']),
    );
  });

  it('빈 원문은 거절', () => {
    expect(() => parseAndNormalizePolicy('  \n ', opts)).toThrow('보험 증권 복사 텍스트를 입력해 주세요.');
  });

  it('손으로 다른 표준 보장에 붙이기·미분류로 돌리기', () => {
    const { policy } = parseAndNormalizePolicy(SAMPLE_PIPE_SPLIT_CANCER, opts);
    const support = policy.riders[8]!;
    const moved = reassignRider(support, 'CAN_01', SAMPLE_COVERAGE_MASTER);
    expect(moved).toMatchObject({ isMatched: true, isIncludedInCalc: true, standardCode: 'CAN_01', riderName: '일반암 진단비(유사암 제외)' });
    const back = reassignRider(moved, UNCLASSIFIED_CODE, SAMPLE_COVERAGE_MASTER);
    expect(back).toMatchObject({ isMatched: false, isIncludedInCalc: false, riderName: '암진단보험료납입지원특약' });
    expect(reassignRider(support, 'NOPE', SAMPLE_COVERAGE_MASTER)).toBe(support);
  });

  it('마스터가 바뀌면 원문 이름으로 다시 대조하고 금액은 지킨다', () => {
    const { policy } = parseAndNormalizePolicy(SAMPLE_LINE_STYLE, opts);
    const onlyCancer = SAMPLE_COVERAGE_MASTER.filter((m) => m.standardCode === 'CAN_01');
    const [re] = rematchPolicies([policy], onlyCancer);
    expect(codes(re!)).toEqual(['CAN_01', UNCLASSIFIED_CODE, UNCLASSIFIED_CODE, UNCLASSIFIED_CODE]);
    expect(re!.riders.map((r) => r.coverageAmount)).toEqual(policy.riders.map((r) => r.coverageAmount));
  });

  it('다시 대조: 손으로 붙인 코드와 합산 제외는 지키고, onlyUnmatched 면 미분류만 본다', () => {
    const { policy } = parseAndNormalizePolicy(SAMPLE_PIPE_SPLIT_CANCER, opts);
    const riders = [...policy.riders];
    riders[8] = reassignRider(riders[8]!, 'CAN_01', SAMPLE_COVERAGE_MASTER); // 납입지원을 손으로 일반암에
    riders[0] = { ...riders[0]!, isIncludedInCalc: false }; // 뇌혈관을 합산에서 뺌
    const [re] = rematchPolicies([{ ...policy, riders }], SAMPLE_COVERAGE_MASTER);
    expect(re!.riders[8]).toMatchObject({ standardCode: 'CAN_01', isMatched: true });
    expect(re!.riders[0]).toMatchObject({ standardCode: 'CVA_01', isIncludedInCalc: false });
    // 코드가 마스터에서 빠졌다(미분류) 돌아와도 사용자 제외는 남는다
    const [gone] = rematchPolicies([re!], SAMPLE_COVERAGE_MASTER.filter((m) => m.standardCode !== 'CVA_01'));
    expect(gone!.riders[0]).toMatchObject({ isMatched: false, isIncludedInCalc: false });
    const [back] = rematchPolicies([gone!], SAMPLE_COVERAGE_MASTER);
    expect(back!.riders[0]).toMatchObject({ standardCode: 'CVA_01', isMatched: true, isIncludedInCalc: false });
    // 제외 → 다시 대조 → 손으로 다시 붙이면(합산 포함) 다음 다시 대조에서도 포함
    const included = reassignRider(back!.riders[0]!, 'CVA_01', SAMPLE_COVERAGE_MASTER);
    const [again] = rematchPolicies([{ ...back!, riders: [included, ...back!.riders.slice(1)] }], SAMPLE_COVERAGE_MASTER);
    expect(again!.riders[0]).toMatchObject({ standardCode: 'CVA_01', isIncludedInCalc: true });

    const learned = SAMPLE_COVERAGE_MASTER.map((m) =>
      m.standardCode === 'ETC_04' ? { ...m, includeKeywords: [...m.includeKeywords, '보험료납입지원'] } : m,
    );
    const [only] = rematchPolicies([policy], learned, { onlyUnmatched: true });
    expect(only!.riders[0]).toBe(policy.riders[0]);
    expect(only!.riders[8]!.standardCode).toBe(UNCLASSIFIED_CODE); // 납입지원은 보장이 아니라 여전히 매칭 안 됨
  });
});

describe('보장분석', () => {
  const policyOf = (text: string, status: PolicyStatus = PolicyStatus.ACTIVE): InsurancePolicy => ({
    ...parseAndNormalizePolicy(text, opts).policy,
    status,
  });

  it('MAX_PER_POLICY: 한 증권 안에서 쪼개 적힌 통합암은 가장 큰 것 하나만', () => {
    const p = policyOf(SAMPLE_PIPE_SPLIT_CANCER);
    expect(aggregateCoverage([p], { standardCode: 'CAN_03', calcMethod: 'MAX_PER_POLICY' })).toEqual({
      totalAmount: 50_000_000,
      matchedRiderCount: 3,
    });
    // 다른 증권끼리는 더한다.
    expect(aggregateCoverage([p, p], { standardCode: 'CAN_03', calcMethod: 'MAX_PER_POLICY' }).totalAmount).toBe(100_000_000);
    expect(aggregateCoverage([p], { standardCode: 'CAN_03', calcMethod: 'SUM' }).totalAmount).toBe(150_000_000);
  });

  it('유지만 현재, 권유는 권유 포함에만, 해지는 빠진다', () => {
    const active = policyOf(SAMPLE_LINE_STYLE);
    const recommended = policyOf(SAMPLE_BLOCK_STYLE, PolicyStatus.RECOMMENDED);
    const terminated = policyOf(SAMPLE_INSURER_ABOVE, PolicyStatus.TERMINATED);
    const rows = analyzeCoverage([active, recommended, terminated], SAMPLE_COVERAGE_MASTER);
    expect(rows).toHaveLength(113);
    const can01 = rows.find((r) => r.standardCode === 'CAN_01')!;
    expect(can01).toMatchObject({
      recommendedAmount: 50_000_000,
      currentAmount: 30_000_000,
      withRecommendedAmount: 50_000_000,
      shortageAmount: 20_000_000,
      achievementRate: 60,
      withRecommendedRate: 100,
      diagnosis: DiagnosisStatus.INSUFFICIENT,
      matchedRiderCount: 1,
    });
    const hrt02 = rows.find((r) => r.standardCode === 'HRT_02')!;
    expect(hrt02).toMatchObject({ currentAmount: 0, diagnosis: DiagnosisStatus.UNSUBSCRIBED });
    expect(hrt02.withRecommendedAmount).toBe(10_000_000);
    // 해지 증권의 표적항암은 어디에도 없다.
    expect(rows.find((r) => r.standardCode === 'CAN_07')).toMatchObject({ currentAmount: 0, withRecommendedAmount: 0 });
    expect(rows.find((r) => r.standardCode === 'ETC_01')).toMatchObject({ diagnosis: DiagnosisStatus.SUFFICIENT });
  });

  it('합산에서 뺀 특약은 세지 않는다', () => {
    const p = policyOf(SAMPLE_LINE_STYLE);
    const excluded = { ...p, riders: p.riders.map((r) => ({ ...r, isIncludedInCalc: false })) };
    expect(aggregateCoverage([excluded], { standardCode: 'CAN_01', calcMethod: 'SUM' })).toEqual({ totalAmount: 0, matchedRiderCount: 0 });
  });

  it('권장금액 0 인 항목: 가입하면 100%, 아니면 0%', () => {
    const item: CoverageMasterItem = { standardCode: 'CAN_01', categoryGroup: 'g', standardName: 'x', recommendedAmount: 0, calcMethod: 'SUM', priority: 1, includeKeywords: ['암'], excludeKeywords: [] };
    expect(analyzeCoverage([policyOf(SAMPLE_LINE_STYLE)], [item])[0]).toMatchObject({ achievementRate: 100, diagnosis: DiagnosisStatus.SUFFICIENT });
    expect(analyzeCoverage([], [item])[0]).toMatchObject({ achievementRate: 0, diagnosis: DiagnosisStatus.UNSUBSCRIBED });
  });

  it('월 보험료 합계', () => {
    const s = summarizePremiums([
      policyOf(SAMPLE_LINE_STYLE),
      policyOf(SAMPLE_BLOCK_STYLE, PolicyStatus.RECOMMENDED),
      policyOf(SAMPLE_INSURER_ABOVE, PolicyStatus.TERMINATED),
    ]);
    expect(s).toEqual({ activeCount: 1, recommendedCount: 1, terminatedCount: 1, monthlyActiveTotal: 118_500, monthlyRecommendedTotal: 45_000 });
  });
});
