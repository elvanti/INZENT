// 실손의료보험 세대별 계산 기준표. 숫자는 모두 이 표에만 둔다(고칠 때 여기만 고친다).
// 확인 출처(2026-11-17 조회): 4세대 출시 발표(2020-12, 금융위원회) 보도 — 비즈워치 2020-12-10, CEO스코어데일리 2020-12-11, 지역내일 2020-12-24.
// verified: false 인 값은 위 출처에 없는 값이다([확인필요], 표준약관 대조 전). 화면은 이 표시를 그대로 보여 준다.

export const SILSON_GENERATIONS = ['gen3', 'gen4'] as const;
export type SilsonGeneration = (typeof SILSON_GENERATIONS)[number];

export const SILSON_GENERATION_LABELS: Record<SilsonGeneration, string> = {
  gen3: '3세대(2017.4~2021.6)',
  gen4: '4세대(2021.7~)',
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
}

export const SILSON_RULES: Record<SilsonGeneration, SilsonRuleSet> = {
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
};
