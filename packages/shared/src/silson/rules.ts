// 실손의료보험 세대별 계산 기준표. 숫자는 모두 이 표에만 둔다(고칠 때 여기만 고친다).
// 확인 출처(2026-11-17 조회): 4세대 출시 발표(2020-12, 금융위원회) 보도 — 비즈워치 2020-12-10, CEO스코어데일리 2020-12-11, 지역내일 2020-12-24.
// 5세대(2026-05-06 출시) 확인 출처(2026-12-07 조회): 국민일보 2026-05-06 「'반값' 5세대 실손 오늘부터 판매」, 네이트뉴스(2026-05-05) 「5세대 실손 6일 출시」,
//   파이낸셜뉴스 2026-11-29, 토스뱅크 5세대 실손 안내.
// verified: false 인 값은 위 출처에 없는 값이다([확인필요], 표준약관 대조 전). 화면은 이 표시를 그대로 보여 준다.

export const SILSON_GENERATIONS = ['gen2', 'gen3', 'gen4', 'gen5'] as const;
export type SilsonGeneration = (typeof SILSON_GENERATIONS)[number];

export const SILSON_GENERATION_LABELS: Record<SilsonGeneration, string> = {
  gen2: '2세대(2009.10~2017.3)',
  gen3: '3세대(2017.4~2021.6)',
  gen4: '4세대(2021.7~)',
  gen5: '5세대(2026.5~)',
};

/** 의료기관 종별. */
export const SILSON_GRADES = ['clinic', 'hospital', 'general', 'tertiary'] as const;
export type SilsonGrade = (typeof SILSON_GRADES)[number];
export const SILSON_GRADE_LABELS: Record<SilsonGrade, string> = {
  clinic: '의원',
  hospital: '병원',
  general: '종합병원',
  tertiary: '상급종합병원',
};

/** 비급여 종류. 3대 비급여(3세대 특약 분리 항목)와 그 밖. */
export const SILSON_NONCOVERED_KINDS = ['general', 'manual', 'injection', 'mri'] as const;
export type SilsonNonCoveredKind = (typeof SILSON_NONCOVERED_KINDS)[number];
export const SILSON_NONCOVERED_LABELS: Record<SilsonNonCoveredKind, string> = {
  general: '일반 비급여',
  manual: '도수·체외충격파·증식치료',
  injection: '비급여 주사',
  mri: '비급여 MRI·MRA',
};

/** 표의 값 하나. verified=false 는 [확인필요]. */
export interface SilsonValue<T> {
  value: T;
  verified: boolean;
  note?: string | undefined;
}

const v = <T>(value: T, note?: string): SilsonValue<T> => ({ value, verified: true, note });
const u = <T>(value: T, note?: string): SilsonValue<T> => ({ value, verified: false, note });

export interface SilsonRuleSet {
  generation: SilsonGeneration;
  /** 급여 자기부담률(선택형이 있으면 고를 수 있는 값). */
  coveredRates: SilsonValue<readonly number[]>;
  /** 비급여 자기부담률(일반). */
  nonCoveredRate: SilsonValue<number>;
  /** 3대 비급여 자기부담률·통원 최소 공제(3세대 특약). 4세대는 비급여 특약 전체 기준을 쓴다. */
  riderRate: SilsonValue<number>;
  riderMinDeductible: SilsonValue<number>;
  /**
   * 통원(외래) 최소 공제. 3세대는 급여·비급여(일반)를 합쳐 한 번, 4세대는 급여·비급여 따로.
   * 종별 값.
   */
  outpatientMinDeductible: SilsonValue<Record<SilsonGrade, number>>;
  /** 4세대 비급여 통원 최소 공제. */
  nonCoveredMinDeductible: SilsonValue<number>;
  /** 처방조제 최소 공제(3세대). 4세대는 외래와 합쳐 본다. */
  pharmacyMinDeductible: SilsonValue<number> | null;
  /** 통원 회당 보상 한도(원). 3세대는 외래+처방 합산, 4세대는 급여·비급여 각각. */
  outpatientPerVisitLimit: SilsonValue<number>;
  /** 입원 연간 한도(급여·비급여 각각, 원). */
  inpatientAnnualLimit: SilsonValue<number>;
  /** 처방조제 회당 한도(원). 2세대만(외래 한도와 따로 적용). */
  pharmacyPerVisitLimit?: SilsonValue<number> | undefined;
  /** 5세대 중증(산정특례) 급여 자기부담률. */
  severeCoveredRate?: SilsonValue<number> | undefined;
  /** 5세대 통원 급여: 건강보험 외래 본인부담률(종별)과 연동. 자기부담률 = max(이 값, 급여 최저율). */
  nhisOutpatientRates?: SilsonValue<Record<SilsonGrade, number>> | undefined;
  /** 5세대 비중증 비급여 연간 한도(원). 중증 비급여는 inpatientAnnualLimit. */
  nonSevereAnnualLimit?: SilsonValue<number> | undefined;
  /** 5세대 중증 비급여: 상급·종합병원 입원 연간 자기부담 상한(원). */
  severeInpatientDeductibleCap?: SilsonValue<number> | undefined;
  /** 5세대 비중증 비급여 병·의원 입원 회당 한도 */
  nonSevereInpatientPerStayLimit?: SilsonValue<number> | undefined;
}

/**
 * 2세대 가입 시기별 자기부담률(%). 입원은 급여·비급여 따로, 통원은 급여·비급여·처방 모두 outpatient 한 값.
 * 출처: 참조 시안(info/reference/dashboard-reference.html) 값, 약관 확인 필요(전부 verified=false).
 */
export const SILSON_GEN2_SUBS = ['2009', '2013_opt1', '2013_opt2', '2015'] as const;
export type SilsonGen2Sub = (typeof SILSON_GEN2_SUBS)[number];
export const SILSON_GEN2_SUB_LABELS: Record<SilsonGen2Sub, string> = {
  '2009': '2009.10~2012.12',
  '2013_opt1': '2013.1~2015.8 선택형',
  '2013_opt2': '2013.1~2015.8 표준형',
  '2015': '2015.9~2017.3',
};
export const SILSON_GEN2_SUB_RATES: SilsonValue<
  Record<SilsonGen2Sub, { coveredInpatient: number; nonCoveredInpatient: number; outpatient: number }>
> = {
  value: {
    '2009': { coveredInpatient: 10, nonCoveredInpatient: 10, outpatient: 10 },
    '2013_opt1': { coveredInpatient: 10, nonCoveredInpatient: 10, outpatient: 10 },
    '2013_opt2': { coveredInpatient: 20, nonCoveredInpatient: 20, outpatient: 20 },
    '2015': { coveredInpatient: 10, nonCoveredInpatient: 20, outpatient: 10 },
  },
  verified: false,
  note: '2세대 가입 시기별 자기부담률: 참조 시안 값, 약관 확인 필요',
};

export const SILSON_RULES: Record<SilsonGeneration, SilsonRuleSet> = {
  // 2세대: 3대 비급여가 일반 비급여에 합쳐진다. 통원은 급여+비급여 합산 공제 max(종별 최소, 비율), 외래 한도와 처방 한도 따로.
  // 아래 값은 전부 참조 시안 값, 약관 확인 필요.
  gen2: {
    generation: 'gen2',
    coveredRates: u([10, 20], '참조 시안 값, 약관 확인 필요. 실제 비율은 SILSON_GEN2_SUB_RATES'),
    nonCoveredRate: u(10, '참조 시안 값, 약관 확인 필요'),
    riderRate: u(10, '2세대는 3대 비급여 특약 없음. 일반 비급여에 합산(참조 시안 값, 약관 확인 필요)'),
    riderMinDeductible: u(0, '2세대는 특약 분리 없음'),
    outpatientMinDeductible: u(
      { clinic: 10_000, hospital: 15_000, general: 20_000, tertiary: 20_000 },
      '참조 시안 값, 약관 확인 필요',
    ),
    nonCoveredMinDeductible: u(0, '2세대는 급여·비급여 합산 공제'),
    pharmacyMinDeductible: u(8_000, '참조 시안 값, 약관 확인 필요'),
    outpatientPerVisitLimit: u(250_000, '참조 시안 값, 약관 확인 필요(통원 외래 회당)'),
    pharmacyPerVisitLimit: u(50_000, '참조 시안 값, 약관 확인 필요(처방조제 회당)'),
    inpatientAnnualLimit: u(50_000_000, '참조 시안에 입원 한도 없음. 3세대 값을 준용(미사용, 약관 확인 필요)'),
  },
  gen3: {
    generation: 'gen3',
    coveredRates: v([10, 20], '급여 10% 또는 20%(가입 때 선택)'),
    nonCoveredRate: v(20),
    riderRate: u(30, '3대 비급여 특약 30%'),
    riderMinDeductible: u(20_000, '3대 비급여 특약 통원 회당 최소 2만원'),
    outpatientMinDeductible: u(
      { clinic: 10_000, hospital: 15_000, general: 20_000, tertiary: 20_000 },
      '출처는 "외래 1만~2만원"까지만 확인. 종별 1만·1.5만·2만 나눔은 [확인필요]',
    ),
    nonCoveredMinDeductible: u(0, '3세대는 급여·비급여 합산 공제'),
    pharmacyMinDeductible: v(8_000, '처방 8천원'),
    outpatientPerVisitLimit: v(300_000, '통원 회당 30만원(4세대에서 20만원으로 축소 전)'),
    inpatientAnnualLimit: u(50_000_000, '입원 연 5천만원 [확인필요]'),
  },
  gen4: {
    generation: 'gen4',
    coveredRates: v([20], '급여 20% 단일'),
    nonCoveredRate: v(30, '비급여(특약) 30%'),
    riderRate: v(30, '4세대는 비급여 전체가 특약, 30%'),
    riderMinDeductible: v(30_000, '비급여 통원 최소 3만원'),
    outpatientMinDeductible: v(
      { clinic: 10_000, hospital: 10_000, general: 20_000, tertiary: 20_000 },
      '급여 통원 1만원, 상급·종합병원 2만원',
    ),
    nonCoveredMinDeductible: v(30_000, '비급여 통원 최소 3만원'),
    pharmacyMinDeductible: null,
    outpatientPerVisitLimit: u(200_000, '통원 회당 20만원 확인. 급여·비급여 각각인지는 [확인필요]'),
    inpatientAnnualLimit: v(50_000_000, '입원 급여·비급여 각 연 5천만원'),
  },
  // 5세대(2026.5 출시): 비급여를 중증(riderRate 30%)·비중증(nonCoveredRate 50%)으로 나눈다.
  // 비중증 비급여 중 도수·체외충격파·비급여 주사는 보장 제외(계산에서 0원).
  gen5: {
    generation: 'gen5',
    coveredRates: v([20], '급여 입원 20%(4세대와 같음), 통원은 건강보험 본인부담률과 연동(최저 20%)'),
    severeCoveredRate: u(20, '중증(산정특례) 통원 급여는 건강보험 연동 없이 20%로 본 값 [확인필요]'),
    nhisOutpatientRates: v(
      { clinic: 30, hospital: 40, general: 50, tertiary: 60 },
      '건강보험 외래 본인부담률(의원 30·병원 40·종합 50·상급 60%)과 연동',
    ),
    nonCoveredRate: v(50, '비중증 비급여 자기부담 50%'),
    riderRate: v(30, '중증 비급여 자기부담 30%'),
    riderMinDeductible: u(30_000, '중증 비급여 통원 최소 3만원(2차 자료) [확인필요]'),
    outpatientMinDeductible: u(
      { clinic: 10_000, hospital: 10_000, general: 20_000, tertiary: 20_000 },
      '급여 통원 최소 1만~2만원 보도. 종별 나눔은 4세대 준용 [확인필요]',
    ),
    nonCoveredMinDeductible: u(
      50_000,
      '비중증 비급여 통원 max(5만원, 50%)(2026-05 출시 보도, CodeRabbit 지적 2026-12-10) [확인필요]',
    ),
    pharmacyMinDeductible: null,
    outpatientPerVisitLimit: u(200_000, '통원 회당 20만원(4세대 준용, 급여·비급여 각각) [확인필요]'),
    inpatientAnnualLimit: v(50_000_000, '급여·중증 비급여 연 5천만원'),
    nonSevereAnnualLimit: v(10_000_000, '비중증 비급여 연 1천만원'),
    nonSevereInpatientPerStayLimit: u(
      3_000_000,
      '비중증 비급여 입원 회당 300만원(보도). 병·의원에만인지 모든 종별인지 자료가 엇갈려 병·의원에만 적용 [확인필요]',
    ),
    severeInpatientDeductibleCap: u(
      5_000_000,
      '중증 비급여 상급·종합병원 입원 연간 자기부담 500만원 상한(토스뱅크 안내) [확인필요]',
    ),
  },
};
