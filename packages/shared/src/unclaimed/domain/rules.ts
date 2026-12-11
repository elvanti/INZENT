// 미청구 보험금 판정 기준표. 기간·KCD 범위·코드별 규칙은 모두 이 표에만 둔다(고칠 때 여기만 고친다).
// verified: false 인 값은 표준약관·질병분류표로 확인하지 않은 값이다. 이 값이 판정에 쓰인 후보는 "청구 가능"이 될 수 없다.
import { kcdInRange } from '../../hira-disclosure/kcd.js';
import type { SilsonGeneration } from '../../silson/index.js';

/** 표의 값 하나. verified=false 는 [확인필요]. */
export interface RuleValue<T> {
  value: T;
  verified: boolean;
  note?: string;
}

export const UNCLAIMED_COMMON = {
  claimYears: { value: 3, verified: true, note: '상법 662조 소멸시효' } as RuleValue<number>,
  urgentDays: { value: 90, verified: true, note: '내부 기준: 기한까지 90일 이하면 임박' } as RuleValue<number>,
  fractureEpisodeDays: {
    value: 30,
    verified: false,
    note: '같은 부위 군 골절을 한 사고로 묶는 간격',
  } as RuleValue<number>,
  outpatientChainGapDays: {
    value: 30,
    verified: false,
    note: '금액 없는 외래를 한 후보로 잇는 간격',
  } as RuleValue<number>,
  paidLookaheadDays: { value: 180, verified: true, note: '사고일 모를 때 지급일을 대조하는 범위' } as RuleValue<number>,
  silsonPaidTolerance: {
    value: 0.1,
    verified: true,
    note: '실손 지급액이 예상액과 같다고 보는 오차',
  } as RuleValue<number>,
};

type Range = readonly (readonly [string, string])[];

export interface DiagnosisGroup {
  id: string;
  label: string;
  ranges: RuleValue<Range>;
  exclude?: Range;
}

const FRACTURE_RANGES: Range = [
  ['S02', 'S02'],
  ['S12', 'S12'],
  ['S22', 'S22'],
  ['S32', 'S32'],
  ['S42', 'S42'],
  ['S52', 'S52'],
  ['S62', 'S62'],
  ['S72', 'S72'],
  ['S82', 'S82'],
  ['S92', 'S92'],
  ['T02', 'T02'],
  ['T08', 'T08'],
  ['T10', 'T10'],
  ['T12', 'T12'],
];

const MINOR_CANCER_EXCLUDE: Range = [
  ['C44', 'C44'],
  ['C73', 'C73'],
];

export const DIAGNOSIS_GROUPS = {
  cancer: {
    id: 'cancer',
    label: '일반암',
    ranges: { value: [['C00', 'C97']], verified: false, note: '유사암(C44·C73) 제외. 약관마다 다름' },
    exclude: MINOR_CANCER_EXCLUDE,
  },
  minor_cancer: {
    id: 'minor_cancer',
    label: '유사암',
    ranges: {
      value: [
        ['C44', 'C44'],
        ['C73', 'C73'],
        ['D00', 'D09'],
        ['D37', 'D48'],
      ],
      verified: false,
      note: '약관마다 범위가 다름',
    },
  },
  cerebrovascular: { id: 'cerebrovascular', label: '뇌혈관질환', ranges: { value: [['I60', 'I69']], verified: true } },
  stroke: {
    id: 'stroke',
    label: '뇌졸중',
    ranges: {
      value: [
        ['I60', 'I63'],
        ['I65', 'I66'],
      ],
      verified: true,
    },
  },
  cerebral_hemorrhage: {
    id: 'cerebral_hemorrhage',
    label: '뇌출혈',
    ranges: { value: [['I60', 'I62']], verified: true },
  },
  ischemic_heart: {
    id: 'ischemic_heart',
    label: '허혈성심장질환',
    ranges: { value: [['I20', 'I25']], verified: true },
  },
  acute_mi: { id: 'acute_mi', label: '급성심근경색', ranges: { value: [['I21', 'I23']], verified: true } },
  fracture: {
    id: 'fracture',
    label: '골절',
    ranges: { value: FRACTURE_RANGES, verified: false, note: '약관 골절 범위 대조 전' },
  },
  fracture_no_tooth: {
    id: 'fracture_no_tooth',
    label: '골절(치아파절 제외)',
    ranges: { value: FRACTURE_RANGES, verified: false, note: '약관 골절 범위 대조 전' },
    exclude: [['S02.5', 'S02.5']],
  },
  burn: { id: 'burn', label: '화상', ranges: { value: [['T20', 'T32']], verified: true } },
} as const satisfies Record<string, DiagnosisGroup>;

export type DiagnosisGroupId = keyof typeof DIAGNOSIS_GROUPS;

/**
 * 약관상 보장 제외일 수 있는 상병(R14): 임신·출산(O00–O99), 선천 기형(Q00–Q99), 정신·행동(F04–F99).
 * 질병수술비·질병입원일당에서 이 상병이면 확인 필요로 둔다. 상품마다 면책 범위가 달라 미확인 값이다.
 */
export const POSSIBLY_EXCLUDED_KCD: RuleValue<Range> = {
  value: [
    ['O00', 'O99'],
    ['Q00', 'Q99'],
    ['F04', 'F99'],
  ],
  verified: false,
  note: '약관상 보장 제외일 수 있음',
};

export function kcdInRanges(kcd: string, ranges: Range): boolean {
  return ranges.some(([a, b]) => kcdInRange(kcd, a, b));
}

export type RiderRule =
  | { kind: 'silson_covered' }
  | {
      kind: 'diagnosis';
      group: DiagnosisGroupId;
      alwaysCheck: string | null;
      waitingDays: RuleValue<number> | null;
      reduction: { days: RuleValue<number>; rate: RuleValue<number> } | null;
    }
  | { kind: 'surgery'; cause: 'disease' | 'injury'; excludeNames: readonly string[]; alwaysCheck: string | null }
  | { kind: 'inpatient_daily'; cause: 'disease' | 'injury' };

const CANCER_CHECK = '조직검사 등 확정 진단 서류 필요';
const BRAIN_HEART_CHECK = '영상·검사 결과로 확정 진단 필요';
const BURN_CHECK = '심재성 2도 이상 여부 확인';
export const SURGERY_CLASS_CHECK = '수술 분류표·병원 종별 확인 필요';

const cancerRule = (group: 'cancer'): RiderRule => ({
  kind: 'diagnosis',
  group,
  alwaysCheck: CANCER_CHECK,
  waitingDays: { value: 90, verified: false, note: '상품마다 다름' },
  reduction: {
    days: { value: 365, verified: false, note: '상품마다 다름' },
    rate: { value: 0.5, verified: false, note: '상품마다 다름' },
  },
});
const brainHeart = (group: DiagnosisGroupId): RiderRule => ({
  kind: 'diagnosis',
  group,
  alwaysCheck: BRAIN_HEART_CHECK,
  waitingDays: null,
  reduction: null,
});
const fractureRule = (group: DiagnosisGroupId): RiderRule => ({
  kind: 'diagnosis',
  group,
  alwaysCheck: null,
  waitingDays: null,
  reduction: null,
});
const classSurgery = (cause: 'disease' | 'injury'): RiderRule => ({
  kind: 'surgery',
  cause,
  excludeNames: [],
  alwaysCheck: SURGERY_CLASS_CHECK,
});

/** 설계 §5.4 표의 코드만 둔다. 없는 코드는 판정하지 않는다. */
export const RIDER_RULES: Readonly<Record<string, RiderRule>> = {
  SIL_01: { kind: 'silson_covered' },
  SIL_03: { kind: 'silson_covered' },
  CAN_01: cancerRule('cancer'),
  CAN_03: cancerRule('cancer'),
  CAN_02: { kind: 'diagnosis', group: 'minor_cancer', alwaysCheck: CANCER_CHECK, waitingDays: null, reduction: null },
  CVA_01: brainHeart('cerebrovascular'),
  CVA_02: brainHeart('stroke'),
  CVA_03: brainHeart('cerebral_hemorrhage'),
  HRT_01: brainHeart('ischemic_heart'),
  HRT_02: brainHeart('acute_mi'),
  INJ_02: fractureRule('fracture_no_tooth'),
  INJ_03: fractureRule('fracture'),
  INJ_06: { kind: 'diagnosis', group: 'burn', alwaysCheck: BURN_CHECK, waitingDays: null, reduction: null },
  SRG_04: { kind: 'surgery', cause: 'disease', excludeNames: [], alwaysCheck: null },
  SRG_12: { kind: 'surgery', cause: 'injury', excludeNames: [], alwaysCheck: null },
  SRG_01: { kind: 'surgery', cause: 'disease', excludeNames: ['백내장', '대장용종', '용종절제'], alwaysCheck: null },
  ...Object.fromEntries(
    ['SRG_02', 'SRG_03', 'SRG_05', 'SRG_06', 'SRG_07', 'SRG_08', 'SRG_09'].map((c) => [c, classSurgery('disease')]),
  ),
  // 상해 수술비(병원 등급별)·상해 종수술비
  ...Object.fromEntries(
    ['SRG_10', 'SRG_11', 'SRG_13', 'SRG_14', 'SRG_15', 'SRG_16', 'SRG_17'].map((c) => [c, classSurgery('injury')]),
  ),
  HSP_03: { kind: 'inpatient_daily', cause: 'injury' },
  HSP_05: { kind: 'inpatient_daily', cause: 'disease' },
};

export function ruleFor(standardCode: string): RiderRule | null {
  if (standardCode.startsWith('ETC_')) return null;
  return Object.hasOwn(RIDER_RULES, standardCode) ? RIDER_RULES[standardCode]! : null;
}

/** 계약일로 실손 세대를 추정한다. 2009-10-01 이전(1세대)은 계산 기준이 없어 null. */
export function inferSilsonGeneration(contractDate: string): SilsonGeneration | null {
  if (contractDate < '2009-10-01') return null;
  if (contractDate < '2017-04-01') return 'gen2';
  if (contractDate < '2021-07-01') return 'gen3';
  if (contractDate < '2026-05-01') return 'gen4';
  return 'gen5';
}

/** 상해 코드(S·T·V~Y). */
export function isInjuryKcd(kcd: string | null): boolean {
  return kcd !== null && /^[STVWXY]/i.test(kcd);
}

export function kcdInGroup(kcd: string, group: DiagnosisGroup): boolean {
  return kcdInRanges(kcd, group.ranges.value) && !kcdInRanges(kcd, group.exclude ?? []);
}
