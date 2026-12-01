import { describe, expect, it } from 'vitest';
import { SILSON_RULES, calculateSilson, type SilsonInput } from '../src/index.js';

const base = (p: Partial<SilsonInput>): SilsonInput => ({
  generation: 'gen4',
  careType: 'outpatient',
  grade: 'clinic',
  coveredSelfPay: 0,
  nonCovered: [],
  ...p,
});
const pay = (p: Partial<SilsonInput>) => calculateSilson(base(p));
const rows = (p: Partial<SilsonInput>) => pay(p).lines.map((l) => [l.key, l.amount, l.deductible, l.payout]);

describe('기준표', () => {
  it('4세대: 급여 20%·비급여 30%·통원 공제 1만/2만·비급여 3만은 확인된 값', () => {
    const g = SILSON_RULES.gen4;
    expect([g.coveredRates.value, g.nonCoveredRate.value, g.nonCoveredMinDeductible.value]).toEqual([[20], 30, 30_000]);
    expect(g.outpatientMinDeductible.value).toEqual({ clinic: 10_000, hospital: 10_000, general: 20_000, tertiary: 20_000 });
    expect([g.coveredRates.verified, g.nonCoveredRate.verified, g.outpatientMinDeductible.verified]).toEqual([true, true, true]);
    expect(g.outpatientPerVisitLimit.verified).toBe(false);
  });
  it('3세대: 급여 10/20%·비급여 20%·처방 8천원 확인, 종별 공제 나눔은 [확인필요]', () => {
    const g = SILSON_RULES.gen3;
    expect([g.coveredRates.value, g.nonCoveredRate.value, g.pharmacyMinDeductible?.value]).toEqual([[10, 20], 20, 8_000]);
    expect(g.outpatientMinDeductible.verified).toBe(false);
  });
});

describe('4세대 통원', () => {
  it('의원: 급여 max(1만, 20%), 비급여 max(3만, 30%)', () => {
    const r = pay({ coveredSelfPay: 50_000, nonCovered: [{ kind: 'general', amount: 100_000 }] });
    expect(r.lines.map((l) => [l.key, l.deductible, l.payout])).toEqual([
      ['covered', 10_000, 40_000],
      ['noncovered', 30_000, 70_000],
    ]);
    expect([r.totalAmount, r.totalDeductible, r.totalPayout]).toEqual([150_000, 40_000, 110_000]);
    expect(r.warnings).toEqual([]);
  });

  it('상급종합: 급여 최소 2만, 3대 비급여도 비급여 특약 기준', () => {
    expect(rows({ grade: 'tertiary', coveredSelfPay: 30_000, nonCovered: [{ kind: 'manual', amount: 80_000 }] })).toEqual([
      ['covered', 30_000, 20_000, 10_000],
      ['noncovered', 80_000, 30_000, 50_000],
    ]);
  });

  it('외래와 처방을 합쳐 한 번 공제', () => {
    expect(rows({ coveredSelfPay: 12_000, pharmacySelfPay: 8_000 })).toEqual([['covered', 20_000, 10_000, 10_000]]);
  });

  it('공제보다 적으면 0원', () => {
    expect(rows({ coveredSelfPay: 8_000 })).toEqual([['covered', 8_000, 8_000, 0]]);
  });

  it('회당 한도 20만원 [확인필요] 경고', () => {
    const r = pay({ nonCovered: [{ kind: 'mri', amount: 600_000 }] });
    expect(r.totalPayout).toBe(200_000);
    expect(r.warnings).toEqual(['per_visit_limit', 'unverified_rule']);
    expect(r.unverified.some((u) => u.includes('20만원'))).toBe(true);
  });

  it('비급여 특약 없으면 비급여 0원', () => {
    const r = pay({ coveredSelfPay: 50_000, nonCovered: [{ kind: 'general', amount: 100_000 }], hasNonCoveredRider: false });
    expect(r.totalPayout).toBe(40_000);
    expect(r.warnings).toEqual(['no_rider']);
  });
});

describe('4세대 입원', () => {
  it('공제 없이 비율만, 확인된 기준만 쓰면 경고 없음', () => {
    const r = pay({ careType: 'inpatient', coveredSelfPay: 1_000_000, nonCovered: [{ kind: 'general', amount: 2_000_000 }] });
    expect(r.lines.map((l) => l.payout)).toEqual([800_000, 1_400_000]);
    expect(r.totalPayout).toBe(2_200_000);
    expect(r.warnings).toEqual([]);
  });
  it('입원에 처방을 넣으면 무시하고 알림', () => {
    expect(pay({ careType: 'inpatient', coveredSelfPay: 100_000, pharmacySelfPay: 5_000 }).warnings).toEqual(['pharmacy_inpatient']);
  });
});

describe('3세대', () => {
  it('통원 병원: 급여·비급여 합산 공제 max(1.5만, 급여20%+비급여20%), 두 줄에 나눠 표시', () => {
    const r = pay({ generation: 'gen3', grade: 'hospital', coveredSelfPay: 20_000, nonCovered: [{ kind: 'general', amount: 30_000 }] });
    expect(r.lines.map((l) => [l.key, l.deductible, l.payout])).toEqual([
      ['covered', 6_000, 14_000],
      ['noncovered', 9_000, 21_000],
    ]);
    expect(r.totalPayout).toBe(35_000);
    expect(r.warnings).toEqual(['unverified_rule']);
  });

  it('급여 10% 선택형 + 처방 max(8천원, 10%)', () => {
    const r = pay({ generation: 'gen3', gen3CoveredRate: 10, coveredSelfPay: 200_000, pharmacySelfPay: 15_000 });
    expect(r.lines.map((l) => [l.key, l.payout])).toEqual([
      ['covered', 180_000],
      ['pharmacy', 7_000],
    ]);
  });

  it('통원 회당 30만원(외래+처방 합산)', () => {
    const r = pay({ generation: 'gen3', coveredSelfPay: 500_000 });
    expect(r.totalPayout).toBe(300_000);
    expect(r.warnings).toContain('per_visit_limit');
  });

  it('3대 비급여 특약: 통원 max(2만, 30%), 특약 없으면 0원', () => {
    expect(rows({ generation: 'gen3', nonCovered: [{ kind: 'manual', amount: 100_000 }] })).toEqual([['rider_manual', 100_000, 30_000, 70_000]]);
    const none = pay({ generation: 'gen3', nonCovered: [{ kind: 'manual', amount: 100_000 }], hasNonCoveredRider: false });
    expect([none.totalPayout, none.warnings.includes('no_rider')]).toEqual([0, true]);
  });

  it('입원: 급여 10%·비급여 20%·3대 특약 30%', () => {
    const r = pay({
      generation: 'gen3',
      careType: 'inpatient',
      gen3CoveredRate: 10,
      coveredSelfPay: 1_000_000,
      nonCovered: [
        { kind: 'general', amount: 500_000 },
        { kind: 'injection', amount: 200_000 },
      ],
    });
    expect(r.lines.map((l) => [l.key, l.payout])).toEqual([
      ['covered', 900_000],
      ['noncovered', 400_000],
      ['rider_injection', 140_000],
    ]);
  });

  it('고를 수 없는 급여율은 기본값과 경고', () => {
    const r = pay({ generation: 'gen3', gen3CoveredRate: 30 as 10, coveredSelfPay: 100_000, grade: 'clinic' });
    expect(r.totalPayout).toBe(80_000);
    expect(r.warnings).toContain('rate_not_allowed');
  });
});

it('잘못된 금액은 계산하지 않음', () => {
  expect(pay({ coveredSelfPay: -1 }).warnings).toEqual(['invalid_amount']);
  expect(pay({ nonCovered: [{ kind: 'general', amount: 1.5 }] }).lines).toEqual([]);
});

// 2·5세대 골든: info/reference/dashboard-reference.html computeSilsonForGen을 손으로 따라가 얻은 값(UX-30). 값은 모두 시안 기준.
describe('2세대(참조 시안)', () => {
  const D = {
    coveredSelfPay: 45_000,
    nonCovered: [
      { kind: 'general', amount: 90_000 },
      { kind: 'manual', amount: 160_000 },
    ],
    pharmacySelfPay: 15_000,
  } as const;
  const t = (p: Partial<SilsonInput>) => {
    const r = pay({ generation: 'gen2', ...p });
    return [r.totalPayout, r.totalDeductible];
  };
  it('입원: 2009 급여·비급여(3대 합산) 10%, 처방은 무시', () => {
    expect(t({ careType: 'inpatient', ...D })).toEqual([265_500, 29_500]);
  });
  it('입원: 2013 표준형 20%, 2015는 급여 10%·비급여 20%', () => {
    const p = { careType: 'inpatient', coveredSelfPay: 100_000, nonCovered: [{ kind: 'general', amount: 100_000 }] } as const;
    expect(t({ ...p, gen2Sub: '2013_opt2' })).toEqual([160_000, 40_000]);
    expect(t({ ...p, gen2Sub: '2015' })).toEqual([170_000, 30_000]);
  });
  it('통원: 외래 한도 25만·처방 한도·처방 최소공제 8,000', () => {
    expect(t({ ...D })).toEqual([257_000, 53_000]);
  });
  it('통원: 최소공제 경계(의원 1만), 공제가 금액보다 크면 금액까지, 표준형 20%·종합 2만', () => {
    expect(t({ coveredSelfPay: 50_000 })).toEqual([40_000, 10_000]);
    expect(t({ coveredSelfPay: 5_000 })).toEqual([0, 5_000]);
    expect(t({ grade: 'general', coveredSelfPay: 30_000, gen2Sub: '2013_opt2' })).toEqual([10_000, 20_000]);
  });
});

describe('5세대(참조 시안, 도입 추진안 가정치)', () => {
  const D = {
    coveredSelfPay: 45_000,
    nonCovered: [
      { kind: 'general', amount: 90_000 },
      { kind: 'manual', amount: 160_000 },
    ],
    pharmacySelfPay: 15_000,
  } as const;
  const t = (p: Partial<SilsonInput>) => {
    const r = pay({ generation: 'gen5', ...p });
    return [r.totalPayout, r.totalDeductible];
  };
  it('입원: 급여 30%(중증 20%)·비급여 40%·특약 50%', () => {
    expect(t({ careType: 'inpatient', ...D })).toEqual([165_500, 129_500]);
    expect(t({ careType: 'inpatient', ...D, gen5Severe: true })).toEqual([170_000, 125_000]);
  });
  it('통원 의원: 급여 최소 1.5만, 비급여 최소 4만, 특약 max(5만, 50%)', () => {
    expect(t({ ...D })).toEqual([172_000, 138_000]);
  });
  it('통원: 급여 한도 15만 경계 초과', () => {
    expect(t({ grade: 'general', coveredSelfPay: 300_000 })).toEqual([150_000, 150_000]);
  });
  it('통원: 중증이라도 종합·상급 최소 2.5만, 비급여 4만 최소공제 경계', () => {
    expect(t({ grade: 'tertiary', coveredSelfPay: 100_000, gen5Severe: true })).toEqual([75_000, 25_000]);
    expect(t({ nonCovered: [{ kind: 'general', amount: 100_000 }] })).toEqual([60_000, 40_000]);
  });
});
