// 실손 예상 보험금 계산. **예상치**다: 실제 지급액은 약관·보험사 심사로 정해진다([법률 검토] 손해사정 영역).
// 방법(한 번의 진료 기준):
// - 입원: 대상 금액 × (1 − 자기부담률). 공제 없음.
// - 통원 3세대: (급여 + 일반 비급여)를 합쳐 공제 = max(종별 최소 공제, 급여×급여율 + 비급여×비급여율). 처방조제는 따로 max(8천원, 비율).
//   외래와 처방 지급액 합계에 회당 한도. 3대 비급여는 특약: 공제 max(2만원, 30%), 특약 미가입이면 0.
// - 통원 4세대: 급여 공제 max(종별 최소, 20%), 비급여(특약) 공제 max(3만원, 30%). 외래·처방 합쳐 한 번. 급여·비급여 각각 회당 한도.
// - 5세대: 급여 입원 20%, 통원은 max(최소, 급여×max(20%, 건강보험 외래 본인부담률)). 비급여는 중증 30%·비중증 50%,
//   비중증은 도수·체외충격파·비급여 주사 보장 제외, 연 한도 중증 5천만·비중증 1천만.
import {
  SILSON_GEN2_SUB_RATES,
  SILSON_RULES,
  type SilsonGen2Sub,
  type SilsonGeneration,
  type SilsonGrade,
  type SilsonNonCoveredKind,
  type SilsonValue,
} from './rules.js';

export type SilsonCareType = 'inpatient' | 'outpatient';

export interface SilsonNonCoveredItem {
  kind: SilsonNonCoveredKind;
  /** 원. */
  amount: number;
}

export interface SilsonInput {
  generation: SilsonGeneration;
  careType: SilsonCareType;
  grade: SilsonGrade;
  /** 급여 본인부담금(영수증의 '본인부담금', 공단부담금 제외). 원. */
  coveredSelfPay: number;
  nonCovered: readonly SilsonNonCoveredItem[];
  /** 통원 처방조제(약국) 급여 본인부담금. 4세대는 외래 급여에 더해 본다. */
  pharmacySelfPay?: number | undefined;
  /** 3세대 급여 자기부담률 선택(10 또는 20). 기본 20. */
  gen3CoveredRate?: 10 | 20 | undefined;
  /** 비급여 특약 가입 여부(3세대: 3대 비급여 특약, 4세대: 비급여 특약). 기본 true. */
  hasNonCoveredRider?: boolean | undefined;
  /** 2세대 가입 시기. 기본 '2009'. */
  gen2Sub?: SilsonGen2Sub | undefined;
  /** 5세대 중증(암·뇌·심장·희귀난치 등, 산정특례) 여부: 중증 비급여(30%)로 보고 급여는 건강보험 연동 없이 20%. 기본 false. */
  gen5Severe?: boolean | undefined;
  /**
   * 5세대 통원: 외래+처방 급여 총액(공단부담금+본인부담금). 주면 실제 건강보험 부담률(본인부담 합 ÷ 급여 총액,
   * 외래·약국 가중평균)로 계산하고, 없으면 종별 외래 본인부담률로 추정한다.
   */
  coveredTotal?: number | undefined;
}

export type SilsonLineKey = 'covered' | 'noncovered' | 'pharmacy' | 'rider_manual' | 'rider_injection' | 'rider_mri';

export interface SilsonLine {
  key: SilsonLineKey;
  label: string;
  /** 대상 금액(원). */
  amount: number;
  /** 자기부담·공제(원). */
  deductible: number;
  /** 예상 지급(원). 한도 적용 후. */
  payout: number;
  /** 계산식 설명(화면 표시용). */
  formula: string;
}

export type SilsonWarning =
  | 'invalid_amount'
  | 'no_rider'
  | 'unverified_rule'
  | 'per_visit_limit'
  | 'inpatient_annual_limit'
  | 'pharmacy_inpatient'
  | 'rate_not_allowed'
  | 'gen5_excluded'
  | 'per_stay_limit';

export const SILSON_WARNING_LABELS: Record<SilsonWarning, string> = {
  invalid_amount: '금액은 0 이상의 정수(원)여야 합니다',
  no_rider: '비급여 특약이 없어 비급여는 보상하지 않습니다',
  unverified_rule: '표준약관으로 확인하지 않은 기준이 들어간 계산입니다([확인필요])',
  per_visit_limit: '통원 회당 한도로 줄었습니다',
  inpatient_annual_limit: '입원 연간 한도로 줄었습니다(올해 이미 받은 보험금은 빼지 않은 값)',
  pharmacy_inpatient: '입원에는 처방조제를 따로 넣지 않습니다(무시함)',
  rate_not_allowed: '이 세대에서 고를 수 없는 급여 자기부담률입니다(기본값 사용)',
  gen5_excluded: '5세대 비중증 비급여에서 도수·체외충격파·증식치료와 비급여 주사는 보장하지 않습니다',
  per_stay_limit: '입원 회당 한도로 줄었습니다',
};

export interface SilsonResult {
  lines: SilsonLine[];
  totalAmount: number;
  totalDeductible: number;
  totalPayout: number;
  warnings: SilsonWarning[];
  /** 계산에 쓴 [확인필요] 기준 설명. */
  unverified: string[];
}

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const okAmount = (n: number) => Number.isSafeInteger(n) && n >= 0;
/** 비율 곱은 원 단위 내림(보험금 계산 관행 [확인필요]). */
const pct = (amount: number, rate: number) => Math.floor((amount * rate) / 100);

const RIDER_KEYS: Record<Exclude<SilsonNonCoveredKind, 'general'>, SilsonLineKey> = {
  manual: 'rider_manual',
  injection: 'rider_injection',
  mri: 'rider_mri',
};
const RIDER_LABELS: Record<Exclude<SilsonNonCoveredKind, 'general'>, string> = {
  manual: '도수·체외충격파·증식치료',
  injection: '비급여 주사',
  mri: '비급여 MRI·MRA',
};

export function calculateSilson(input: SilsonInput): SilsonResult {
  const rules = SILSON_RULES[input.generation];
  const warnings: SilsonWarning[] = [];
  const unverified = new Set<string>();
  const use = <T>(val: { value: T; verified: boolean; note?: string | undefined }): T => {
    if (!val.verified) unverified.add(val.note ?? '기준값');
    return val.value;
  };
  const amounts = [
    input.coveredSelfPay,
    input.pharmacySelfPay ?? 0,
    input.coveredTotal ?? 0,
    ...input.nonCovered.map((n) => n.amount),
  ];
  if (!amounts.every(okAmount)) {
    return {
      lines: [],
      totalAmount: 0,
      totalDeductible: 0,
      totalPayout: 0,
      warnings: ['invalid_amount'],
      unverified: [],
    };
  }
  const hasRider = input.hasNonCoveredRider ?? true;
  let coveredRate = rules.coveredRates.value.at(-1) as number;
  if (input.generation === 'gen3' && input.gen3CoveredRate !== undefined) {
    if (rules.coveredRates.value.includes(input.gen3CoveredRate)) coveredRate = input.gen3CoveredRate;
    else warnings.push('rate_not_allowed');
  }
  const sumKind = (kinds: readonly SilsonNonCoveredKind[]) =>
    input.nonCovered.filter((n) => kinds.includes(n.kind)).reduce((s, n) => s + n.amount, 0);
  const generalNC = sumKind(['general']);
  const lines: SilsonLine[] = [];
  const line = (key: SilsonLineKey, label: string, amount: number, deductible: number, formula: string) => {
    const d = Math.min(amount, deductible);
    lines.push({ key, label, amount, deductible: d, payout: amount - d, formula });
  };

  if (input.careType === 'inpatient') {
    if ((input.pharmacySelfPay ?? 0) > 0) warnings.push('pharmacy_inpatient');
    if (input.generation !== 'gen2')
      line('covered', '급여', input.coveredSelfPay, pct(input.coveredSelfPay, coveredRate), `급여 × ${coveredRate}%`);
    if (input.generation === 'gen2') {
      const r = use(SILSON_GEN2_SUB_RATES)[input.gen2Sub ?? '2009'];
      const all = sumKind(['general', 'manual', 'injection', 'mri']);
      line(
        'covered',
        '급여',
        input.coveredSelfPay,
        pct(input.coveredSelfPay, r.coveredInpatient),
        `급여 × ${r.coveredInpatient}%`,
      );
      line(
        'noncovered',
        '비급여(3대 비급여 포함)',
        all,
        pct(all, r.nonCoveredInpatient),
        `비급여 × ${r.nonCoveredInpatient}%`,
      );
    } else if (input.generation === 'gen4') {
      const nc = sumKind(['general', 'manual', 'injection', 'mri']);
      if (nc > 0 && !hasRider) {
        warnings.push('no_rider');
        line('noncovered', '비급여(특약 없음)', nc, nc, '특약 없음');
      } else
        line('noncovered', '비급여', nc, pct(nc, use(rules.nonCoveredRate)), `비급여 × ${rules.nonCoveredRate.value}%`);
    } else if (input.generation === 'gen5') {
      gen5NonCovered(true);
    } else {
      // 3세대: 일반 비급여 + 3대 비급여(특약) 분리
      const ncRate = use(rules.nonCoveredRate);
      line('noncovered', '비급여', generalNC, pct(generalNC, ncRate), `비급여 × ${ncRate}%`);
      riderLines(true);
    }
    // 입원 연간 한도: 4세대는 급여·비급여 각각, 그 밖은 합산(3대 비급여 특약 줄은 특약 한도를 따로 쓴다).
    // 올해 이미 받은 보험금은 입력에 없어 이번 청구만으로 자른다
    const annual = { warning: 'inpatient_annual_limit' as const, label: '입원 연간 한도' };
    if (input.generation === 'gen4') {
      applyLimit(['covered'], rules.inpatientAnnualLimit, annual);
      applyLimit(['noncovered'], rules.inpatientAnnualLimit, annual);
    } else if (input.generation === 'gen5') {
      applyLimit(['covered'], rules.inpatientAnnualLimit, annual);
      if (!input.gen5Severe && (input.grade === 'clinic' || input.grade === 'hospital'))
        applyLimit(['noncovered'], rules.nonSevereInpatientPerStayLimit!, {
          warning: 'per_stay_limit',
          label: '입원 회당 한도',
        });
      applyLimit(['noncovered'], input.gen5Severe ? rules.inpatientAnnualLimit : rules.nonSevereAnnualLimit!, annual);
    } else applyLimit(['covered', 'noncovered'], rules.inpatientAnnualLimit, annual);
  } else if (input.generation === 'gen2') {
    const rate = use(SILSON_GEN2_SUB_RATES)[input.gen2Sub ?? '2009'].outpatient;
    const minDed = use(rules.outpatientMinDeductible)[input.grade];
    const all = sumKind(['general', 'manual', 'injection', 'mri']);
    const base = input.coveredSelfPay + all;
    const total = Math.min(Math.max(minDed, pct(base, rate)), base);
    const coveredDed = base === 0 ? 0 : Math.round((total * input.coveredSelfPay) / base);
    const formula = `급여+비급여(3대 포함) 합산 공제 max(${won(minDed)}, ${rate}%) = ${won(total)}`;
    line('covered', '급여', input.coveredSelfPay, coveredDed, formula);
    line('noncovered', '비급여(3대 비급여 포함)', all, total - coveredDed, formula);
    const ph = input.pharmacySelfPay ?? 0;
    if (ph > 0) {
      const phMin = use(rules.pharmacyMinDeductible!);
      line('pharmacy', '처방조제', ph, Math.max(phMin, pct(ph, rate)), `max(${won(phMin)}, 처방×${rate}%)`);
    }
    applyLimit(['covered', 'noncovered'], rules.outpatientPerVisitLimit);
    applyLimit(['pharmacy'], rules.pharmacyPerVisitLimit!);
  } else if (input.generation === 'gen3') {
    const minDed = use(rules.outpatientMinDeductible)[input.grade];
    const ncRate = use(rules.nonCoveredRate);
    const base = input.coveredSelfPay + generalNC;
    const ratio = pct(input.coveredSelfPay, coveredRate) + pct(generalNC, ncRate);
    const total = Math.min(Math.max(minDed, ratio), base);
    // 합산 공제를 급여·비급여 금액 비율로 나눠 보여 준다(두 줄 합 = 합산 공제).
    const coveredDed = base === 0 ? 0 : Math.round((total * input.coveredSelfPay) / base);
    const formula = `급여+비급여 합산 공제 max(${won(minDed)}, 급여×${coveredRate}%+비급여×${ncRate}%) = ${won(total)}`;
    line('covered', '급여', input.coveredSelfPay, coveredDed, formula);
    line('noncovered', '비급여', generalNC, total - coveredDed, formula);
    const ph = input.pharmacySelfPay ?? 0;
    if (ph > 0) {
      const phMin = use(rules.pharmacyMinDeductible!);
      line(
        'pharmacy',
        '처방조제',
        ph,
        Math.max(phMin, pct(ph, coveredRate)),
        `max(${won(phMin)}, 처방×${coveredRate}%)`,
      );
    }
    applyLimit(['covered', 'noncovered', 'pharmacy'], rules.outpatientPerVisitLimit);
    riderLines(false);
  } else if (input.generation === 'gen5') {
    const minDed = use(rules.outpatientMinDeductible)[input.grade];
    const covered = input.coveredSelfPay + (input.pharmacySelfPay ?? 0);
    const total = input.coveredTotal ?? 0;
    // 실제 부담률 = 본인부담 합 ÷ 급여 총액(외래·약국을 금액으로 가중). 총액을 모르면 종별 외래 본인부담률로 추정
    const actual = !input.gen5Severe && total > 0 && covered <= total ? (covered * 100) / total : null;
    const rate = input.gen5Severe
      ? use(rules.severeCoveredRate!)
      : Math.max(coveredRate, actual ?? use(rules.nhisOutpatientRates!)[input.grade]);
    const why = input.gen5Severe
      ? '중증'
      : actual !== null
        ? `건강보험 실제 부담률 ${Math.round(actual * 10) / 10}%(본인부담 ${won(covered)} ÷ 급여 총액 ${won(total)})`
        : '건강보험 본인부담률 연동(종별 추정)';
    line(
      'covered',
      '급여(외래+처방)',
      covered,
      Math.max(minDed, pct(covered, rate)),
      `max(${won(minDed)}, 급여×${Math.round(rate * 10) / 10}%) · ${why}`,
    );
    gen5NonCovered(false);
    applyLimit(['covered'], rules.outpatientPerVisitLimit);
    applyLimit(['noncovered'], rules.outpatientPerVisitLimit);
  } else {
    const minDed = use(rules.outpatientMinDeductible)[input.grade];
    const covered = input.coveredSelfPay + (input.pharmacySelfPay ?? 0);
    line(
      'covered',
      '급여(외래+처방)',
      covered,
      Math.max(minDed, pct(covered, coveredRate)),
      `max(${won(minDed)}, 급여×${coveredRate}%)`,
    );
    const nc = sumKind(['general', 'manual', 'injection', 'mri']);
    if (nc > 0 && !hasRider) {
      warnings.push('no_rider');
      line('noncovered', '비급여(특약 없음)', nc, nc, '특약 없음');
    } else {
      const ncMin = use(rules.nonCoveredMinDeductible);
      const ncRate = use(rules.nonCoveredRate);
      line('noncovered', '비급여', nc, Math.max(ncMin, pct(nc, ncRate)), `max(${won(ncMin)}, 비급여×${ncRate}%)`);
    }
    applyLimit(['covered'], rules.outpatientPerVisitLimit);
    applyLimit(['noncovered'], rules.outpatientPerVisitLimit);
  }

  /** 5세대 비급여: 중증이면 모든 비급여를 중증 30%, 아니면 비중증 50%(도수·주사는 보장 제외). */
  function gen5NonCovered(inpatient: boolean) {
    const severe = input.gen5Severe ?? false;
    const covered = severe ? sumKind(['general', 'manual', 'injection', 'mri']) : sumKind(['general', 'mri']);
    const label = severe ? '중증 비급여' : '비중증 비급여';
    if (covered > 0 && !hasRider) {
      warnings.push('no_rider');
      line('noncovered', `${label}(특약 없음)`, covered, covered, '특약 없음');
    } else if (covered > 0) {
      const rate = use(severe ? rules.riderRate : rules.nonCoveredRate);
      let ded = pct(covered, rate);
      let formula = `${label} × ${rate}%`;
      if (!inpatient) {
        const min = use(severe ? rules.riderMinDeductible : rules.nonCoveredMinDeductible);
        ded = Math.max(min, ded);
        formula = `max(${won(min)}, ${label}×${rate}%)`;
      } else if (severe && (input.grade === 'general' || input.grade === 'tertiary')) {
        const cap = rules.severeInpatientDeductibleCap!;
        if (ded > cap.value) {
          use(cap);
          ded = cap.value;
          formula += ` · 연간 자기부담 상한 ${won(cap.value)}`;
        }
      }
      line('noncovered', label, covered, ded, formula);
    }
    if (severe) return;
    for (const kind of ['manual', 'injection'] as const) {
      const amt = sumKind([kind]);
      if (amt === 0) continue;
      warnings.push('gen5_excluded');
      line(RIDER_KEYS[kind], `${RIDER_LABELS[kind]}(비중증 보장 제외)`, amt, amt, '5세대 비중증 보장 제외');
    }
  }

  function riderLines(inpatient: boolean) {
    for (const kind of ['manual', 'injection', 'mri'] as const) {
      const amt = sumKind([kind]);
      if (amt === 0) continue;
      if (!hasRider) {
        warnings.push('no_rider');
        line(RIDER_KEYS[kind], `${RIDER_LABELS[kind]}(특약 없음)`, amt, amt, '특약 없음');
        continue;
      }
      const rate = use(rules.riderRate);
      if (inpatient) line(RIDER_KEYS[kind], RIDER_LABELS[kind], amt, pct(amt, rate), `특약 × ${rate}%`);
      else {
        const min = use(rules.riderMinDeductible);
        line(
          RIDER_KEYS[kind],
          RIDER_LABELS[kind],
          amt,
          Math.max(min, pct(amt, rate)),
          `max(${won(min)}, 특약×${rate}%)`,
        );
      }
    }
  }

  /** 한도는 실제로 깎을 때만 기준값으로 쓴 것으로 센다([확인필요] 표시도 그때만). */
  function applyLimit(
    keys: SilsonLineKey[],
    rule: SilsonValue<number>,
    kind: { warning: SilsonWarning; label: string } = { warning: 'per_visit_limit', label: '회당 한도' },
  ) {
    const limit = rule.value;
    const target = lines.filter((l) => keys.includes(l.key));
    let over = target.reduce((s, l) => s + l.payout, 0) - limit;
    if (over <= 0) return;
    use(rule);
    warnings.push(kind.warning);
    // 뒤 줄부터 깎는다.
    for (const l of [...target].reverse()) {
      const cut = Math.min(l.payout, over);
      l.payout -= cut;
      // 한도 초과분은 그 줄의 공제에 넣어 대상 = 공제 + 지급이 줄과 합계 모두 맞게 한다
      l.deductible += cut;
      over -= cut;
      if (cut > 0) l.formula += ` · ${kind.label} ${won(limit)}`;
    }
  }

  const visible = lines.filter((l) => l.amount > 0);
  if (unverified.size > 0) warnings.push('unverified_rule');
  return {
    lines: visible,
    totalAmount: visible.reduce((s, l) => s + l.amount, 0),
    totalDeductible: visible.reduce((s, l) => s + (l.amount - l.payout), 0),
    totalPayout: visible.reduce((s, l) => s + l.payout, 0),
    warnings: [...new Set(warnings)],
    unverified: [...unverified],
  };
}
