import { describe, expect, it } from 'vitest';
import { addDays } from '../src/hira-disclosure/dates.js';
import type {
  MedicalProcedure,
  MedicalVisit,
  PaidRecord,
  PriorClaim,
  UnclaimedInput,
  UnclaimedPolicy,
} from '../src/index.js';
import {
  DIAGNOSIS_GROUPS,
  UNCLAIMED_COMMON,
  inferSilsonGeneration,
  isInjuryKcd,
  kcdInGroup,
  ruleFor,
  calculateSilson,
  normalizeInsurerName,
  findUnclaimed,
} from '../src/index.js';
// 내부 단계는 공개 면에 없어 domain 파일에서 직접 가져온다.
import { buildFixedEvents, buildSilsonEvents, dedupeVisits, firstDiagnosisDate } from '../src/unclaimed/domain/events.js';
import { evaluatePolicy, type DraftCandidate, type Evaluated } from '../src/unclaimed/domain/evaluate.js';
import { applyPaidAndClaims } from '../src/unclaimed/domain/match-paid.js';

describe('unclaimed 기준표', () => {
  it('ETC·표에 없는 코드는 규칙이 없다', () => {
    expect(ruleFor('ETC_01')).toBeNull();
    expect(ruleFor('SIL_02')).toBeNull();
    expect(ruleFor('HSP_08')).toBeNull();
  });

  it('코드별 규칙 종류', () => {
    expect(ruleFor('SIL_01')?.kind).toBe('silson_covered');
    const srg = ruleFor('SRG_05');
    expect(srg).toMatchObject({ kind: 'surgery' });
    expect(typeof (srg as { alwaysCheck: string | null }).alwaysCheck).toBe('string');
    expect(ruleFor('SRG_01')).toMatchObject({ kind: 'surgery', excludeNames: ['백내장', '대장용종', '용종절제'] });
    expect(ruleFor('CAN_01')).toMatchObject({ kind: 'diagnosis', group: 'cancer' });
    expect(ruleFor('CAN_02')).toMatchObject({ kind: 'diagnosis', group: 'minor_cancer', waitingDays: null, reduction: null });
    expect(ruleFor('HSP_03')).toMatchObject({ kind: 'inpatient_daily', cause: 'injury' });
    // 상해 수술비(등급별)·상해 종수술비는 상해 규칙
    for (const c of ['SRG_10', 'SRG_11', 'SRG_13', 'SRG_14', 'SRG_15', 'SRG_16', 'SRG_17'])
      expect(ruleFor(c)).toMatchObject({ kind: 'surgery', cause: 'injury' });
    for (const c of ['SRG_02', 'SRG_03', 'SRG_05', 'SRG_09']) expect(ruleFor(c)).toMatchObject({ kind: 'surgery', cause: 'disease' });
  });

  it('암 면책·감액은 미확인 값', () => {
    const r = ruleFor('CAN_03');
    if (r?.kind !== 'diagnosis') throw new Error('diagnosis 규칙이어야 한다');
    expect(r.waitingDays).toMatchObject({ value: 90, verified: false });
    expect(r.reduction?.days).toMatchObject({ value: 365, verified: false });
    expect(r.reduction?.rate).toMatchObject({ value: 0.5, verified: false });
  });

  it('실손 세대 추정', () => {
    expect(inferSilsonGeneration('2009-09-30')).toBeNull();
    expect(inferSilsonGeneration('2009-10-01')).toBe('gen2');
    expect(inferSilsonGeneration('2017-03-31')).toBe('gen2');
    expect(inferSilsonGeneration('2017-04-01')).toBe('gen3');
    expect(inferSilsonGeneration('2021-07-01')).toBe('gen4');
    expect(inferSilsonGeneration('2026-05-01')).toBe('gen5');
  });

  it('상해 KCD 판별', () => {
    for (const k of ['S82.0', 'T21.1', 'V01', 'Y09']) expect(isInjuryKcd(k)).toBe(true);
    expect(isInjuryKcd('I10')).toBe(false);
    expect(isInjuryKcd(null)).toBe(false);
  });

  it('KCD 군 판별', () => {
    expect(kcdInGroup('C44.9', DIAGNOSIS_GROUPS.cancer)).toBe(false);
    expect(kcdInGroup('C50.9', DIAGNOSIS_GROUPS.cancer)).toBe(true);
    expect(kcdInGroup('C44.9', DIAGNOSIS_GROUPS.minor_cancer)).toBe(true);
    expect(kcdInGroup('S02.5', DIAGNOSIS_GROUPS.fracture_no_tooth)).toBe(false);
    expect(kcdInGroup('S02.5', DIAGNOSIS_GROUPS.fracture)).toBe(true);
    expect(kcdInGroup('S82.0', DIAGNOSIS_GROUPS.fracture_no_tooth)).toBe(true);
    expect(kcdInGroup('I63.9', DIAGNOSIS_GROUPS.stroke)).toBe(true);
    expect(kcdInGroup('I64', DIAGNOSIS_GROUPS.stroke)).toBe(false);
    expect(kcdInGroup('T25.1', DIAGNOSIS_GROUPS.burn)).toBe(true);
  });

  it('공통 기준값', () => {
    expect(UNCLAIMED_COMMON.claimYears).toEqual({ value: 3, verified: true, note: expect.any(String) });
    expect(UNCLAIMED_COMMON.urgentDays.value).toBe(90);
    expect(UNCLAIMED_COMMON.fractureEpisodeDays.verified).toBe(false);
  });
});

describe('사건', () => {
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: null,
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 10000,
    coveredSelfPay: 3000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const TODAY = '2026-12-07';

  it('dedupeVisits: 같은 id 하나로, 날짜·기관·id 순', () => {
    const out = dedupeVisits([
      visit({ id: 'b', date: '2026-02-01' }),
      visit({ id: 'a', date: '2026-01-01' }),
      visit({ id: 'b', date: '2026-02-01' }),
    ]);
    expect(out.map((v) => v.id)).toEqual(['a', 'b']);
  });

  it('실손: 같은 날 같은 기관 외래 2줄과 약국을 한 사건으로', () => {
    const ev = buildSilsonEvents(
      [
        visit({ id: 'v1', date: '2026-05-01' }),
        visit({ id: 'v2', date: '2026-05-01', kcd: 'J06.9', coveredSelfPay: 2000 }),
        visit({ id: 'v3', date: '2026-05-01', provider: '다라약국', careType: 'pharmacy', kcd: 'J00', coveredSelfPay: 4000 }),
      ],
      TODAY,
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'silson_visit', kcd: 'J00', pharmacySelfPay: 4000, coveredSelfPay: 5000 });
    expect(ev[0]!.visitIds.sort()).toEqual(['v1', 'v2', 'v3']);
  });

  it('실손: 같은 날 외래가 없으면 약국 단독 사건', () => {
    const ev = buildSilsonEvents(
      [visit({ id: 'p1', date: '2026-05-01', provider: '다라약국', careType: 'pharmacy', coveredSelfPay: 4000 })],
      TODAY,
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]!.pharmacySelfPay).toBe(4000);
  });

  it('실손: 입원 줄 1개 = 사건 1개, 끝날은 date+days-1', () => {
    const ev = buildSilsonEvents(
      [visit({ id: 'h1', date: '2026-03-10', careType: 'inpatient', days: 5, kcd: 'K35.8' })],
      TODAY,
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ careType: 'inpatient', date: '2026-03-10', endDate: '2026-03-14', days: 5 });
  });

  it('실손: 금액 없는 외래는 같은 기관·같은 병군끼리 간격 30일 이내로 묶는다', () => {
    const mk = (id: string, date: string) =>
      visit({ id, date, provider: '가나정형외과', kcd: 'M54.5', coveredSelfPay: null, totalCost: 5000 });
    const ev = buildSilsonEvents(
      [mk('a', '2026-01-03'), mk('b', '2026-01-10'), mk('c', '2026-01-20'), mk('d', '2026-03-30')],
      TODAY,
    );
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ date: '2026-01-03', endDate: '2026-01-20', visitCount: 3, totalCost: 15000 });
    expect(ev[1]).toMatchObject({ date: '2026-03-30', visitCount: 1 });
  });

  it('실손: 시효 지난 금액 없는 외래도 묶되 key 날짜는 첫 진료, 기한·횟수·금액은 시효 안 진료로 센다', () => {
    const mk = (id: string, date: string) =>
      visit({ id, date, provider: '가나정형외과', kcd: 'M54.5', coveredSelfPay: null, totalCost: 5000 });
    // old 는 3년이 지났고(2026-11-20 만료) a 와 19일 간격. 묶음 전체가 만료로 보이면 안 되고(R2), key 는 시간이 지나도 같아야 한다.
    const ev2 = buildSilsonEvents([mk('old', '2023-11-20'), mk('a', '2023-12-10'), mk('b', '2026-11-20')], TODAY);
    expect(ev2.map((e) => e.date)).toEqual(['2023-11-20', '2026-11-20']);
    expect(ev2[0]).toMatchObject({ deadlineFrom: '2023-12-10', visitCount: 1, totalCost: 5000, visitIds: ['a'] });
  });

  it('내일 날짜 진료는 어떤 사건에도 없다', () => {
    const v = visit({ id: 'f', date: '2026-12-08', kcd: 'C50.9' });
    expect(buildSilsonEvents([v], TODAY)).toEqual([]);
    expect(buildFixedEvents([v], [], TODAY)).toEqual([]);
  });

  it('진단: 1회만이면 확신 아님, 서로 다른 날 2회·입원·같은 날 수술이면 확신', () => {
    const one = buildFixedEvents([visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9' })], [], TODAY);
    expect(one.find((e) => e.ruleGroup === 'cancer')).toMatchObject({ kind: 'diagnosis', confident: false });

    const two = buildFixedEvents(
      [visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9' }), visit({ id: 'c2', date: '2025-02-01', kcd: 'C50.9' })],
      [],
      TODAY,
    );
    expect(two.find((e) => e.ruleGroup === 'cancer')).toMatchObject({ confident: true, date: '2025-01-01' });

    const inp = buildFixedEvents(
      [visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9', careType: 'inpatient', days: 3 })],
      [],
      TODAY,
    );
    expect(inp.find((e) => e.ruleGroup === 'cancer')?.confident).toBe(true);

    const surg = buildFixedEvents(
      [visit({ id: 'c1', date: '2025-01-01', kcd: 'C50.9' })],
      [{ date: '2025-01-01', provider: '가나의원', name: '유방절제술', level: 'surgery' }],
      TODAY,
    );
    expect(surg.find((e) => e.ruleGroup === 'cancer')?.confident).toBe(true);
  });

  it('진단: 일반암과 유사암은 군별로 따로 사건이 된다', () => {
    const ev = buildFixedEvents([visit({ id: 'm1', date: '2025-01-01', kcd: 'C44.9' })], [], TODAY);
    const groups = ev.filter((e) => e.kind === 'diagnosis').map((e) => e.ruleGroup);
    expect(groups).toEqual(['minor_cancer']);
  });

  it('골절: 같은 부위를 30일 이내 묶어 사고 1건, 6/1 은 별도', () => {
    const mk = (id: string, date: string) => visit({ id, date, kcd: 'S82.0', provider: '가나정형외과' });
    const ev = buildFixedEvents([mk('a', '2026-02-01'), mk('b', '2026-02-20'), mk('c', '2026-06-01')], [], TODAY);
    const fx = ev.filter((e) => e.kind === 'fracture' && e.ruleGroup === 'fracture');
    expect(fx).toHaveLength(2);
    expect(fx[0]).toMatchObject({ date: '2026-02-01', confident: true, injury: true });
    expect(fx[0]!.visitIds).toEqual(['a', 'b']);
    expect(fx[1]).toMatchObject({ date: '2026-06-01', confident: false });
    expect(ev.filter((e) => e.kind === 'fracture' && e.ruleGroup === 'fracture_no_tooth')).toHaveLength(2);
  });

  it('화상 사건', () => {
    const ev = buildFixedEvents([visit({ id: 'b1', date: '2026-02-01', kcd: 'T25.1' })], [], TODAY);
    expect(ev.find((e) => e.kind === 'burn')).toMatchObject({ ruleGroup: 'burn', confident: false });
  });

  it('수술: 같은 날 같은 기관 진료의 KCD 로 상해 여부를 정한다', () => {
    const procs = [{ date: '2026-04-01', provider: '가나정형외과', name: '수부 정복술', level: 'surgery' as const }];
    const ev = buildFixedEvents([visit({ id: 's1', date: '2026-04-01', provider: '가나정형외과', kcd: 'S62.3' })], procs, TODAY);
    expect(ev.find((e) => e.kind === 'surgery')).toMatchObject({
      injury: true,
      kcd: 'S62.3',
      surgeryLevel: 'surgery',
      surgeryName: '수부 정복술',
    });
    const none = buildFixedEvents([], procs, TODAY);
    expect(none.find((e) => e.kind === 'surgery')).toMatchObject({ kcd: null, injury: false });
  });

  it('입원 사건', () => {
    const ev = buildFixedEvents(
      [visit({ id: 'h1', date: '2026-03-10', careType: 'inpatient', days: 4, kcd: 'S82.0' })],
      [],
      TODAY,
    );
    expect(ev.find((e) => e.kind === 'inpatient')).toMatchObject({ injury: true, endDate: '2026-03-13', days: 4 });
  });

  it('firstDiagnosisDate', () => {
    const vs = [
      visit({ id: 'x2', date: '2024-03-01', kcd: 'C50.1' }),
      visit({ id: 'x1', date: '2023-01-05', kcd: 'C50.9' }),
    ];
    expect(firstDiagnosisDate(vs, DIAGNOSIS_GROUPS.cancer)).toBe('2023-01-05');
    expect(firstDiagnosisDate(vs, DIAGNOSIS_GROUPS.burn)).toBeNull();
  });
});

describe('사건 보정', () => {
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: null,
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 10000,
    coveredSelfPay: null,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });

  it('약국 줄은 기관명을 못 알아봐도 금액 없는 외래 묶음에 들어가지 않는다', () => {
    const ev = buildSilsonEvents(
      [
        visit({ id: 'p1', date: '2026-05-01', provider: '다라온누리', careType: 'pharmacy' }),
        visit({ id: 'p2', date: '2026-05-10', provider: '다라온누리', careType: 'pharmacy' }),
      ],
      '2026-12-07',
    );
    expect(ev).toHaveLength(2);
    expect(ev.every((e) => e.visitCount === 1)).toBe(true);
  });

  it('같은 날·기관·이름의 수술 줄은 사건 1개', () => {
    const p = { date: '2026-04-01', provider: '가나의원', name: '충수절제술', level: 'surgery' as const };
    const ev = buildFixedEvents([], [p, { ...p }], '2026-12-07');
    expect(ev.filter((e) => e.kind === 'surgery')).toHaveLength(1);
  });
});

describe('평가', () => {
  const TODAY = '2026-12-07';
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: 'clinic',
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 50000,
    coveredSelfPay: 30000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const policy = (o: Partial<UnclaimedPolicy> & { riders: UnclaimedPolicy['riders'] }): UnclaimedPolicy => ({
    policyId: 'p1',
    insurerName: '가나생명',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    ...o,
  });
  const rider = (standardCode: string, amount: number, riderName = standardCode) => ({
    riderId: `r-${standardCode}`,
    standardCode,
    riderName,
    amount,
  });
  const run = (p: UnclaimedPolicy, visits: MedicalVisit[], procs: MedicalProcedure[] = [], dataFrom: string | null = '2020-01-01') =>
    evaluatePolicy(p, buildSilsonEvents(visits, TODAY), buildFixedEvents(visits, procs, TODAY), visits, dataFrom, TODAY);
  const cands = (r: Evaluated[]) => r.flatMap((x) => ('candidate' in x ? [x.candidate] : []));
  const excl = (r: Evaluated[]) => r.flatMap((x) => ('excluded' in x ? [x.excluded] : []));

  it('gen4 실손 의원 외래 급여 30,000원 → 청구 가능, 금액은 calculateSilson', () => {
    const v = visit({ id: 'a', date: '2025-03-10' });
    const expected = calculateSilson({
      generation: 'gen4',
      careType: 'outpatient',
      grade: 'clinic',
      coveredSelfPay: 30000,
      nonCovered: [],
    }).totalPayout;
    expect(expected).toBe(20000);
    const c = cands(run(policy({ riders: [rider('SIL_03', 0)] }), [v]));
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({
      tier: 'claimable',
      key: 'p1|SILSON|2025-03-10|가나의원',
      estimate: { amount: 20000 },
    });
    expect(c[0]!.estimate.formula).not.toBe('');
  });

  it('상해 사건엔 SIL_01, 질병엔 SIL_03 이 있어야 한다', () => {
    const inj = visit({ id: 'a', date: '2025-03-10', kcd: 'S82.0' });
    expect(cands(run(policy({ riders: [rider('SIL_03', 0)] }), [inj]))).toHaveLength(0);
    expect(cands(run(policy({ riders: [rider('SIL_01', 0)] }), [inj]))).toHaveLength(1);
  });

  it('gen3 는 확인되지 않은 기준이 쓰여 확인 필요', () => {
    const v = visit({ id: 'a', date: '2025-03-10' });
    const c = cands(run(policy({ startDate: '2018-01-01', silsonGeneration: 'gen3', riders: [rider('SIL_03', 0)] }), [v]));
    expect(c).toHaveLength(1);
    expect(c[0]!.tier).toBe('needs_check');
    expect(c[0]!.checks.join(' ')).toMatch(/확인되지 않은/);
  });

  it('기관 등급을 모르면 의원으로 보고 확인 필요', () => {
    const v = visit({ id: 'a', date: '2025-03-10', providerGrade: null });
    const c = cands(run(policy({ riders: [rider('SIL_03', 0)] }), [v]));
    expect(c[0]!.tier).toBe('needs_check');
    expect(c[0]!.checks).toContain('기관 등급 추정');
  });

  it('세대를 모르면 계약일로 추정하고 확인 필요', () => {
    const v = visit({ id: 'a', date: '2025-03-10' });
    const c = cands(run(policy({ silsonGeneration: null, riders: [rider('SIL_03', 0)] }), [v]));
    expect(c[0]!.reasons).toContain('세대 추정');
    expect(c[0]).toMatchObject({ tier: 'claimable', estimate: { amount: 20000 } });
    const old = cands(run(policy({ startDate: '2005-01-01', silsonGeneration: null, riders: [rider('SIL_03', 0)] }), [v]));
    expect(old[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: null } });
    expect(old[0]!.checks).toContain('1세대 등 계산 기준 없음');
  });

  it('금액 없는 외래: 총진료비 합이 최소 공제 미만이면 제외, 이상이면 영수증 확인', () => {
    const mk = (id: string, date: string, cost: number) => visit({ id, date, coveredSelfPay: null, totalCost: cost, kcd: 'M54.5' });
    const low = run(policy({ riders: [rider('SIL_03', 0)] }), [mk('a', '2026-01-03', 5000), mk('b', '2026-01-10', 3000)]);
    expect(excl(low)).toHaveLength(1);
    expect(excl(low)[0]).toMatchObject({ reason: 'below_deductible', standardCode: 'SILSON' });
    const high = cands(run(policy({ riders: [rider('SIL_03', 0)] }), [mk('a', '2026-01-03', 30000)]));
    expect(high[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: null } });
    expect(high[0]!.checks).toContain('영수증 확인');
  });

  it('실손 입원도 계산하고 입원은 공제 없이 지급', () => {
    const v = visit({ id: 'h', date: '2026-03-10', careType: 'inpatient', days: 3, coveredSelfPay: 100000 });
    const c = cands(run(policy({ riders: [rider('SIL_03', 0)] }), [v]));
    const expected = calculateSilson({
      generation: 'gen4',
      careType: 'inpatient',
      grade: 'clinic',
      coveredSelfPay: 100000,
      nonCovered: [],
    });
    expect(expected.totalDeductible).toBe(20000);
    expect(expected.totalPayout).toBe(80000);
    expect(c[0]!.estimate.amount).toBe(80000);
  });

  const cancerRider = rider('CAN_01', 30_000_000, '암진단비');
  const cancerPolicy = policy({ startDate: '2024-01-01', riders: [cancerRider] });

  // 면책 기간이 verified:false 라 제외하지 않고 확인 필요로 둔다. verified:true 규칙으로 waiting_period 제외를 시험하려면
  // 규칙을 주입해야 하는데 evaluatePolicy 는 ruleFor 표만 쓰므로 여기서는 미확인 경로만 시험한다.
  it('암: 면책 기간 안(미확인 기준) → 제외 없이 확인 필요, 금액 없음', () => {
    const r = run(cancerPolicy, [visit({ id: 'c', date: '2024-02-01', kcd: 'C50.9' })]);
    expect(excl(r)).toEqual([]);
    const c = cands(r);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: null } });
    expect(c[0]!.checks).toContain('면책 기간일 수 있음(약관 확인)');
  });

  it('가입금액이 0이면 no_amount 로 제외', () => {
    const vs = [visit({ id: 'h', date: '2025-05-01', careType: 'inpatient', days: 5, kcd: 'K35.8' })];
    const procs: MedicalProcedure[] = [{ date: '2025-05-01', provider: '가나의원', name: '충수절제술', level: 'surgery' }];
    expect(excl(run(policy({ riders: [rider('HSP_05', 0)] }), vs)).map((x) => x.reason)).toEqual(['no_amount']);
    expect(excl(run(policy({ riders: [rider('SRG_04', 0)] }), vs, procs)).map((x) => x.reason)).toEqual(['no_amount']);
    const fx = [visit({ id: 'f1', date: '2025-02-01', kcd: 'S82.0' }), visit({ id: 'f2', date: '2025-02-10', kcd: 'S82.0' })];
    expect(excl(run(policy({ riders: [rider('INJ_03', 0)] }), fx)).map((x) => x.reason)).toEqual(['no_amount']);
    expect(cands(run(policy({ riders: [rider('INJ_03', 0)] }), fx))).toEqual([]);
  });

  it('암: 감액 기간 안 2회 → 확인 필요, 금액 절반', () => {
    const r = cands(
      run(cancerPolicy, [
        visit({ id: 'c1', date: '2024-06-01', kcd: 'C50.9' }),
        visit({ id: 'c2', date: '2024-07-01', kcd: 'C50.9' }),
      ]),
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: 15_000_000 } });
    expect(r[0]!.checks).toContain('조직검사 등 확정 진단 서류 필요');
  });

  it('암: 계약 전 진단이 있어도 빼지 않고 계약 뒤 첫 진단을 확인 필요로(특약이 있으면 보험사가 인수한 것), 자료가 계약 뒤부터면 가입 전 진단 여부 모름', () => {
    const before = run(cancerPolicy, [
      visit({ id: 'c0', date: '2023-05-01', kcd: 'C50.9' }),
      visit({ id: 'c1', date: '2024-06-01', kcd: 'C50.9' }),
    ]);
    expect(excl(before)).toEqual([]);
    const c = cands(before)[0]!;
    expect(c).toMatchObject({ tier: 'needs_check', event: { date: '2024-06-01', visitIds: ['c1'] } });
    expect(c.checks).toContain('가입 전(2023-05-01) 일반암 진단 기록 — 고지 여부·최초 진단 조건 확인');
    // 계약 전 진단만 있고 계약 뒤 진료가 없으면 낼 것이 없다.
    expect(cands(run(cancerPolicy, [visit({ id: 'c0', date: '2023-05-01', kcd: 'C50.9' })]))).toEqual([]);
    const vs = [visit({ id: 'c1', date: '2024-06-01', kcd: 'C50.9' }), visit({ id: 'c2', date: '2024-07-01', kcd: 'C50.9' })];
    expect(cands(run(cancerPolicy, vs, [], '2024-03-01'))[0]!.checks).toContain('가입 전 진단 여부 모름');
    expect(cands(run(cancerPolicy, vs, [], null))[0]!.checks).toContain('가입 전 진단 여부 모름');
    expect(cands(run(cancerPolicy, vs, [], '2020-01-01'))[0]!.checks).not.toContain('가입 전 진단 여부 모름');
  });

  it('암 1회 의증 → 의증일 수 있음', () => {
    const r = cands(run(cancerPolicy, [visit({ id: 'c1', date: '2024-09-01', kcd: 'C50.9' })]));
    expect(r[0]!.checks).toContain('의증일 수 있음');
  });

  it('골절진단비: 범위가 미확인이라 확인 필요, 사유에 note', () => {
    const p = policy({ riders: [rider('INJ_03', 300_000, '골절진단비')] });
    const r = cands(
      run(p, [visit({ id: 'f1', date: '2025-02-01', kcd: 'S82.0' }), visit({ id: 'f2', date: '2025-02-10', kcd: 'S82.0' })]),
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: 300_000 } });
    expect(r[0]!.checks).toContain('약관 골절 범위 대조 전');
  });

  it('질병수술비: 같은 날 수술 → 청구 가능, 상해수술비만 있으면 후보 없음', () => {
    const vs = [visit({ id: 's', date: '2025-04-01', kcd: 'K35.8' })];
    const procs: MedicalProcedure[] = [{ date: '2025-04-01', provider: '가나의원', name: '충수절제술', level: 'surgery' }];
    const c = cands(run(policy({ riders: [rider('SRG_04', 500_000, '질병수술비')] }), vs, procs));
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ tier: 'claimable', estimate: { amount: 500_000 } });
    expect(cands(run(policy({ riders: [rider('SRG_12', 500_000)] }), vs, procs))).toHaveLength(0);
  });

  it('상해 종수술비: 상해 상병의 수술은 상해 특약 후보, 질병 수술은 상해 특약에 넣지 않는다', () => {
    const procs: MedicalProcedure[] = [{ date: '2025-04-01', provider: '가나정형외과', name: '경골 관혈적 정복술', level: 'surgery' }];
    const inj = [visit({ id: 'i', date: '2025-04-01', kcd: 'S82.1', provider: '가나정형외과' })];
    const p = policy({ riders: [rider('SRG_14', 500_000, '상해2종수술비')] });
    expect(cands(run(p, inj, procs)).map((c) => c.standardCode)).toEqual(['SRG_14']);
    const dis = [visit({ id: 'd', date: '2025-04-01', kcd: 'M17.1', provider: '가나정형외과' })];
    expect(cands(run(p, dis, procs))).toEqual([]);
  });

  it('수술: check 수준·제외 이름·종수술 규칙', () => {
    const vs = [visit({ id: 's', date: '2025-04-01', kcd: 'H25.9' })];
    const proc = (name: string, level: 'surgery' | 'check'): MedicalProcedure[] => [
      { date: '2025-04-01', provider: '가나의원', name, level },
    ];
    expect(cands(run(policy({ riders: [rider('SRG_01', 500_000)] }), vs, proc('백내장 수술', 'surgery')))).toHaveLength(0);
    const chk = cands(run(policy({ riders: [rider('SRG_04', 500_000)] }), vs, proc('주사', 'check')));
    expect(chk[0]!.tier).toBe('needs_check');
    expect(chk[0]!.checks).toContain('수술인지 확인');
    const cls = cands(run(policy({ riders: [rider('SRG_05', 500_000)] }), vs, proc('수술', 'surgery')));
    expect(cls[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: null } });
  });

  it('종수술: 표준 분류표로 종이 정해지면 그 종 특약만 가입금액으로, 다른 종 특약은 제외', () => {
    const vs = [visit({ id: 'p', date: '2025-04-01', kcd: 'K63.5' })];
    const procs: MedicalProcedure[] = [
      { date: '2025-04-01', provider: '가나의원', name: '결장경하 종양 수술-폴립 절제술', level: 'surgery' },
    ];
    const p = policy({
      riders: [rider('SRG_06', 300_000, '1-5종수술특약(2종)'), rider('SRG_09', 3_000_000, '1-5종수술특약(3종)')],
    });
    const r = run(p, vs, procs);
    const c = cands(r);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: 300_000 } });
    expect(c[0]!.reasons).toContain('표준 수술분류표 88-2항 → 2종 수술');
    expect(c[0]!.checks).toContain('가입 상품 약관의 수술분류표로 종 확인');
    expect(excl(r).map((x) => [x.reason, x.detail])).toEqual([['no_rider', '2종 수술(표준 분류표 88-2항) — 3종 특약 아님']]);
    // 분류표에 없는 처치(치과)면 종수술 특약은 제외
    const dental: MedicalProcedure[] = [{ date: '2025-04-01', provider: '가나의원', name: '교합조정술[1치당]', level: 'surgery' }];
    expect(excl(run(p, vs, dental)).map((x) => x.reason)).toEqual(['no_rider', 'no_rider']);
  });

  it('질병입원일당: 5일 → 가입금액 × 5', () => {
    const v = visit({ id: 'h', date: '2025-05-01', careType: 'inpatient', days: 5, kcd: 'K35.8' });
    const c = cands(run(policy({ riders: [rider('HSP_05', 30_000, '질병입원일당')] }), [v]));
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ tier: 'claimable', estimate: { amount: 150_000 } });
  });

  it('계약 기간 밖 사건은 outside_contract', () => {
    const v = visit({ id: 'h', date: '2025-05-01', careType: 'inpatient', days: 5, kcd: 'K35.8' });
    const p = policy({ endDate: '2024-12-31', riders: [rider('HSP_05', 30_000)] });
    expect(excl(run(p, [v])).map((x) => x.reason)).toEqual(['outside_contract']);
  });

  it('소멸시효: 만료·임박', () => {
    const p = policy({ riders: [rider('SIL_03', 0)] });
    const at = (date: string) => run(p, [visit({ id: 'x', date })]);
    expect(excl(at('2023-12-01')).map((x) => x.reason)).toEqual(['expired']);
    const a = cands(at('2024-06-01'))[0]!;
    expect(a).toMatchObject({ deadline: '2027-06-01', daysLeft: 176, urgent: false });
    const b = cands(at('2024-01-01'))[0]!;
    expect(b).toMatchObject({ deadline: '2027-01-01', daysLeft: 25, urgent: true });
    // 기한 당일은 이미 지남
    expect(excl(at('2023-12-07')).map((x) => x.reason)).toEqual(['expired']);
  });

  it('입원 기한은 퇴원일 기준', () => {
    const v = visit({ id: 'h', date: '2023-12-05', careType: 'inpatient', days: 5, kcd: 'K35.8' });
    const c = cands(run(policy({ riders: [rider('HSP_05', 30_000)] }), [v]));
    expect(c[0]!.deadline).toBe('2026-12-09');
  });

  it('규칙 없는 특약은 후보도 제외도 없다', () => {
    expect(run(policy({ riders: [rider('ETC_01', 1000), rider('HSP_08', 1000)] }), [visit({ id: 'x', date: '2025-01-01' })])).toEqual([]);
  });
});

describe('받은 건 대조', () => {
  const pol: UnclaimedPolicy = {
    policyId: 'p1',
    insurerName: '현대해상',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    riders: [{ riderId: 'r1', standardCode: 'SRG_01', riderName: '질병수술비', amount: 500000 }],
  };
  const cand = (o: Partial<DraftCandidate> = {}): DraftCandidate => ({
    key: 'p1|SRG_01|2025-03-12|가나병원|r1',
    tier: 'claimable',
    policyId: 'p1',
    riderId: 'r1',
    standardCode: 'SRG_01',
    label: '질병수술비',
    event: { date: '2025-03-12', endDate: '2025-03-12', provider: '가나병원', kcd: null, diseaseName: '', careType: 'outpatient', days: 1, visitIds: [] },
    estimate: { amount: 500000, formula: '가입금액 500,000원 × 1회' },
    deadline: '2028-03-12',
    daysLeft: 400,
    urgent: false,
    reasons: [],
    checks: [],
    ...o,
  });
  const base = { payments: [] as PaidRecord[] | null, priorClaims: [] as PriorClaim[], dismissedKeys: [] as string[] };
  const paid = (o: Partial<PaidRecord>): PaidRecord => ({
    insurerName: '현대해상화재보험(주)',
    accidentDate: '2025-03-12',
    paidDate: '2025-04-01',
    amount: 150000,
    description: '',
    ...o,
  });
  // 지급 내역은 실손 지급뿐이라 지급 대조는 실손 후보로 시험한다.
  const silCand = (o: Partial<DraftCandidate> = {}): DraftCandidate =>
    cand({ key: 'p1|SILSON|2025-03-12|가나병원', standardCode: 'SILSON', estimate: { amount: 20000, formula: '' }, ...o });
  const apply = (c: DraftCandidate, input: Partial<typeof base>) =>
    applyPaidAndClaims(c, pol, { ...base, ...input });
  const cand1 = (r: ReturnType<typeof apply>): DraftCandidate => {
    if (!('candidate' in r)) throw new Error('제외되면 안 된다');
    return r.candidate;
  };

  it('보험사 이름 표기를 통일한다', () => {
    expect(normalizeInsurerName('현대해상화재보험(주)')).toBe(normalizeInsurerName('현대해상'));
    expect(normalizeInsurerName('삼성화재해상보험 주식회사')).toBe(normalizeInsurerName('삼성화재'));
    expect(normalizeInsurerName('삼성화재해상보험')).toBe(normalizeInsurerName('삼성화재'));
    expect(normalizeInsurerName('메리츠화재해상보험(주)')).toBe(normalizeInsurerName('메리츠화재'));
    expect(normalizeInsurerName('KB손해보험')).toBe(normalizeInsurerName('KB손해보험(주)'));
  });

  it('대상 아님으로 뺀 key 는 dismissed 로 제외', () => {
    const r = apply(cand(), { dismissedKeys: ['p1|SRG_01|2025-03-12|가나병원|r1'] });
    expect(r).toMatchObject({ excluded: { reason: 'dismissed' } });
  });

  it('INZENT 청구 기간과 겹치면 already_claimed', () => {
    const pc: PriorClaim = { insurerName: '현대해상', policyId: null, from: '2025-03-01', to: '2025-03-31', source: 'inzent' };
    expect(apply(cand(), { priorClaims: [pc] })).toMatchObject({ excluded: { reason: 'already_claimed' } });
    expect(apply(cand(), { priorClaims: [{ ...pc, insurerName: '다른생명' }] })).toHaveProperty('candidate');
    expect(apply(cand(), { priorClaims: [{ ...pc, policyId: 'p9' }] })).toHaveProperty('candidate');
  });

  it('같은 사고 같은 보험사 실손 지급은 실손 후보를 빼지 않고 확인 필요로 낮춘다', () => {
    const c = cand1(apply(silCand(), { payments: [paid({})] }));
    expect(c.tier).toBe('needs_check');
    expect(c.checks).toContain('사건 기간 중 150,000원 실손 지급 있음 — 포함 여부 확인');
    expect(c.checks.join()).not.toContain('받은 것으로 보임');
  });

  it('정액 후보는 실손 지급이 가입금액과 같아도 낮추지 않고 근거에 참고만 남긴다', () => {
    const c = cand1(apply(cand(), { payments: [paid({ amount: 500000 })] }));
    expect(c.checks).toEqual([]);
    expect(c.reasons).toContain('같은 사고로 실손 지급 있음(2025-04-01) — 정액 청구 여부는 따로 확인');
  });

  it('실손은 예상액 ±10% 지급이면 받은 것으로 보인다', () => {
    const s = cand({ key: 'p1|SILSON|2025-03-12|가나병원', standardCode: 'SILSON', estimate: { amount: 20000, formula: '' } });
    expect(cand1(apply(s, { payments: [paid({ amount: 21500 })] })).checks.join()).toContain('받은 것으로 보임');
    expect(cand1(apply(s, { payments: [paid({ amount: 25000 })] })).checks.join()).not.toContain('받은 것으로 보임');
  });

  it('다른 보험사 지급은 영향이 없다', () => {
    expect(cand1(apply(cand(), { payments: [paid({ insurerName: '삼성화재' })] })).tier).toBe('claimable');
  });

  it('사고일 없는 지급: 사건 뒤 180일 안이면 대조 불확실, 밖이면 무시', () => {
    const inside = cand1(apply(silCand(), { payments: [paid({ accidentDate: null, paidDate: '2025-06-20' })] }));
    const outside = cand1(apply(silCand(), { payments: [paid({ accidentDate: null, paidDate: '2025-09-28' })] }));
    expect(inside.tier).toBe('needs_check');
    expect(inside.checks.join()).toContain('대조 불확실');
    expect(outside.tier).toBe('claimable');
  });

  it('묶음 외래: 일부 기간만 청구됐으면 확인 필요, 전체를 덮으면 already_claimed', () => {
    const bundle = cand({ event: { ...cand().event, date: '2025-01-03', endDate: '2025-01-20', days: 4 } });
    const pc: PriorClaim = { insurerName: '현대해상', policyId: 'p1', from: '2025-01-15', to: '2025-01-31', source: 'inzent' };
    const part = cand1(apply(bundle, { priorClaims: [pc] }));
    expect(part.tier).toBe('needs_check');
    expect(part.checks.join()).toContain('일부 기간 청구됨');
    expect(apply(bundle, { priorClaims: [{ ...pc, from: '2025-01-01' }] })).toMatchObject({ excluded: { reason: 'already_claimed' } });
  });

  it('입원 기간 안 사고일 지급은 사건 기간 중 지급으로 본다', () => {
    const inp = silCand({ event: { ...cand().event, date: '2025-03-10', endDate: '2025-03-14', careType: 'inpatient', days: 5 } });
    const c = cand1(apply(inp, { payments: [paid({ accidentDate: '2025-03-13' })] }));
    expect(c.checks.join()).toContain('사건 기간 중');
  });

  it('사고일 없는 지급은 사건 끝 날짜 기준으로 180일을 잰다', () => {
    const inp = silCand({ event: { ...cand().event, date: '2025-03-01', endDate: '2025-03-31', careType: 'inpatient', days: 31 } });
    // 끝+150일 = 2025-08-28 (시작+180일 밖이지만 끝+180일 안)
    const c = cand1(apply(inp, { payments: [paid({ accidentDate: null, paidDate: '2025-08-28' })] }));
    expect(c.checks.join()).toContain('대조 불확실');
  });

  it('원본 후보를 바꾸지 않는다', () => {
    const c = cand();
    apply(c, { payments: [paid({})] });
    expect(c.checks).toEqual([]);
    expect(c.tier).toBe('claimable');
  });
});

describe('findUnclaimed', () => {
  const TODAY = '2026-12-07';
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: 'clinic',
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 50000,
    coveredSelfPay: 30000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const policy = (o: Partial<UnclaimedPolicy> & { riders: UnclaimedPolicy['riders'] }): UnclaimedPolicy => ({
    policyId: 'p1',
    insurerName: '가나생명',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    ...o,
  });
  const rider = (standardCode: string, amount: number, riderName = standardCode) => ({
    riderId: `r-${standardCode}`,
    standardCode,
    riderName,
    amount,
  });
  const input = (o: Partial<UnclaimedInput>): UnclaimedInput => ({
    today: TODAY,
    visits: [],
    procedures: [],
    policies: [],
    payments: [],
    priorClaims: [],
    dismissedKeys: [],
    ...o,
  });

  it('반목표 1: 같은 의원 감기 외래 50회(금액 모름)는 청구 가능 0건, 확인 필요 2건 이하', () => {
    const visits = Array.from({ length: 50 }, (_, i) =>
      visit({
        id: `v${i}`,
        date: addDays('2025-01-06', i * 7),
        kcd: 'J06.9',
        totalCost: null,
        coveredSelfPay: null,
      }),
    );
    const r = findUnclaimed(input({ visits, policies: [policy({ riders: [rider('SIL_03', 0)] })] }));
    expect(r.candidates.filter((c) => c.tier === 'claimable')).toHaveLength(0);
    expect(r.candidates.filter((c) => c.tier === 'needs_check').length).toBeLessThanOrEqual(2);
  });

  it('반목표 2: 유방암 진료 1회로 암진단비를 청구 가능으로 올리지 않는다', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10', kcd: 'C50.9', diseaseName: '유방암' })];
    const r = findUnclaimed(input({ visits, policies: [policy({ riders: [rider('CAN_01', 30000000)] })] }));
    expect(r.candidates.filter((c) => c.tier === 'claimable' && c.standardCode !== 'SILSON')).toHaveLength(0);
    const can = r.candidates.find((c) => c.standardCode === 'CAN_01')!;
    expect(can.tier).toBe('needs_check');
    expect(can.checks).toContain('의증일 수 있음');
  });

  it('실손 두 계약이 같은 외래에 겹치면 1건으로 합치고 중복 가입 확인이라 청구 가능 목록에 내지 않는다', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10' })];
    const policies = [
      policy({ policyId: 'p1', riders: [rider('SIL_03', 0)] }),
      policy({ policyId: 'p2', insurerName: '다라화재', riders: [rider('SIL_03', 0)] }),
    ];
    const r = findUnclaimed(input({ visits, policies }));
    expect(r.candidates.filter((c) => c.standardCode === 'SILSON')).toEqual([]);
    const sil = r.excluded.filter((e) => e.reason === 'silson_not_claimable');
    expect(sil).toHaveLength(1);
    expect(sil[0]!.detail).toMatch(/중복 가입/);
    expect(r.totals.claimable).toBe(0);
  });

  it('금액이 모두 모르면 가장 먼저 가입한 계약의 후보를 남긴다', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10', coveredSelfPay: null, totalCost: null })];
    const policies = [
      policy({ policyId: 'pB', startDate: '2023-01-01', riders: [rider('SIL_03', 0)] }),
      policy({ policyId: 'pA', startDate: '2022-06-01', riders: [rider('SIL_03', 0)] }),
    ];
    const r = findUnclaimed(input({ visits, policies }));
    // 금액을 몰라 청구 가능이 아니므로 남긴 1건은 제외 목록에 있다.
    const sil = r.excluded.filter((e) => e.reason === 'silson_not_claimable');
    expect(sil.map((e) => e.policyId)).toEqual(['pA']);
  });

  describe('후보 key 와 사건 단위(CodeRabbit 2026-12-10)', () => {
    const sil = [policy({ riders: [rider('SIL_03', 0)] })];
    const all = (r: ReturnType<typeof findUnclaimed>) => [
      ...r.candidates.map((c) => ({ key: c.key, careType: c.event.careType, amount: c.estimate.amount })),
      ...r.excluded.filter((e) => e.reason !== 'dismissed').map((e) => ({ key: e.key, careType: null, amount: null })),
    ];

    it('기관 띄어쓰기가 달라도 key 가 같고, 옛 key(기관 원문)로 뺀 결정도 그대로 먹고 되돌리기용 key 는 저장된 것', () => {
      const a = findUnclaimed(input({ visits: [visit({ id: 'a', date: '2025-03-10', provider: '다라 병원' })], policies: sil }));
      const b = findUnclaimed(input({ visits: [visit({ id: 'a', date: '2025-03-10', provider: '다라병원' })], policies: sil }));
      expect(all(a).map((x) => x.key)).toEqual(['p1|SILSON|2025-03-10|다라병원']);
      expect(all(b).map((x) => x.key)).toEqual(all(a).map((x) => x.key));
      const old = findUnclaimed(
        input({
          visits: [visit({ id: 'a', date: '2025-03-10', provider: '다라 병원' })],
          policies: sil,
          dismissedKeys: ['p1|SILSON|2025-03-10|다라 병원'],
        }),
      );
      expect(old.candidates).toEqual([]);
      expect(old.excluded.find((e) => e.reason === 'dismissed')?.key).toBe('p1|SILSON|2025-03-10|다라 병원');
    });

    it('같은 날·같은 병원 1일 입원과 외래는 서로 다른 실손 사건(중복 가입으로 합치지 않는다)', () => {
      const visits = [
        visit({ id: 'i', date: '2025-03-10', careType: 'inpatient', days: 1 }),
        visit({ id: 'o', date: '2025-03-10' }),
      ];
      const r = findUnclaimed(input({ visits, policies: sil }));
      expect(r.excluded.filter((e) => e.reason === 'duplicate_silson')).toEqual([]);
      const keys = all(r).map((x) => x.key);
      expect(keys).toContain('p1|SILSON|2025-03-10|가나의원|inpatient');
      expect(keys).toContain('p1|SILSON|2025-03-10|가나의원');
      expect(r.candidates.map((c) => c.checks.join()).join()).not.toContain('중복 가입');
      // 옛 key(입원 구분 없음)로 뺀 입원 결정도 먹는다
      const old = findUnclaimed(
        input({ visits: [visits[0]!], policies: sil, dismissedKeys: ['p1|SILSON|2025-03-10|가나의원'] }),
      );
      expect(old.candidates).toEqual([]);
    });

    it('같은 날·같은 병원 입원 두 줄은 한 입원으로 합치고, 일수·상병이 같으면 확인 없이, 다르면 영수증 확인', () => {
      const line = (id: string, o: Partial<MedicalVisit> = {}) =>
        visit({ id, date: '2025-03-10', careType: 'inpatient', days: 3, coveredSelfPay: 100000, totalCost: 200000, ...o });
      const same = findUnclaimed(input({ visits: [line('a'), line('b')], policies: sil }));
      expect(same.excluded.filter((e) => e.reason === 'duplicate_silson')).toEqual([]);
      const s = [...same.candidates, ...same.excluded].filter((x) => x.key.endsWith('|inpatient'));
      expect(s).toHaveLength(1);
      const diff = findUnclaimed(input({ visits: [line('a'), line('b', { days: 5, kcd: 'K35.8' })], policies: sil }));
      const evs = buildSilsonEvents([line('a'), line('b', { days: 5, kcd: 'K35.8' })], TODAY);
      expect(evs).toHaveLength(1);
      expect(evs[0]).toMatchObject({ visitIds: ['a', 'b'], days: 5, endDate: '2025-03-14', coveredSelfPay: 200000, splitBill: true });
      expect(diff.candidates.filter((c) => c.key.endsWith('|inpatient'))).toEqual([]); // 확인 필요라 목록 밖(실손은 청구 가능만)
      const ev = evaluatePolicy(sil[0]!, evs, [], [], null, TODAY)[0]!;
      expect('candidate' in ev && ev.candidate.checks.some((t) => t.includes('명세서가 여러 장'))).toBe(true);
    });

    it('같은 날 외래 없이 약국만 있고 약국 금액을 알면 계산해 후보로 낸다(외래 0원), 금액 모르면 계산 안 함', () => {
      const ph = (pay: number | null) =>
        visit({ id: 'ph', date: '2025-03-10', provider: '다라약국', careType: 'pharmacy', coveredSelfPay: pay, totalCost: pay });
      const r = findUnclaimed(input({ visits: [ph(50000)], policies: sil }));
      expect(r.candidates).toHaveLength(1);
      expect(r.candidates[0]!.estimate.amount).toBeGreaterThan(0);
      expect(buildSilsonEvents([ph(null)], TODAY)[0]).toMatchObject({ coveredSelfPay: null, pharmacySelfPay: null });
    });
  });

  describe('실손 중복 가입 묶음 대조', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10' })];
    const policies = [
      policy({ policyId: 'p1', startDate: '2022-01-01', riders: [rider('SIL_03', 0)] }),
      policy({ policyId: 'p2', insurerName: '다라화재', startDate: '2023-01-01', riders: [rider('SIL_03', 0)] }),
    ];
    const silson = (r: ReturnType<typeof findUnclaimed>) => r.candidates.filter((c) => c.standardCode === 'SILSON');
    const KEY1 = 'p1|SILSON|2025-03-10|가나의원';
    const KEY2 = 'p2|SILSON|2025-03-10|가나의원';

    it('남긴 후보의 key 를 대상 아님으로 빼면 실손 후보가 없다', () => {
      const r = findUnclaimed(input({ visits, policies, dismissedKeys: [KEY1] }));
      expect(silson(r)).toHaveLength(0);
      expect(r.excluded.map((e) => e.reason)).toContain('dismissed');
    });

    it('합쳐져 빠진 쪽 key 를 대상 아님으로 빼도 실손 후보가 없다', () => {
      const r = findUnclaimed(input({ visits, policies, dismissedKeys: [KEY2] }));
      expect(silson(r)).toHaveLength(0);
    });

    it('p1 청구 이력이 사건을 덮으면 p2 에서도 청구 가능 후보가 나오지 않는다', () => {
      const priorClaims: PriorClaim[] = [
        { insurerName: '가나생명', policyId: 'p1', from: '2025-03-10', to: '2025-03-10', source: 'inzent' },
      ];
      const r = findUnclaimed(input({ visits, policies, priorClaims }));
      expect(silson(r)).toHaveLength(0);
      expect(r.excluded.some((e) => e.reason === 'already_claimed')).toBe(true);
    });

    it('합쳐진 후보는 excluded 에 duplicate_silson 으로 남고 남긴 계약을 적는다', () => {
      const r = findUnclaimed(input({ visits, policies }));
      const d = r.excluded.filter((e) => e.reason === 'duplicate_silson');
      expect(d).toHaveLength(1);
      expect(d[0]!.key).toBe(KEY2);
      expect(d[0]!.detail).toContain('p1');
    });

    it('금액을 아는 두 후보가 다르면 id 가 앞서는 큰 쪽이 아니라 작은 쪽을 남긴다', () => {
      const v = [visit({ id: 'a', date: '2025-03-10', providerGrade: 'general', coveredSelfPay: 400000, totalCost: 500000 })];
      const ps = [
        policy({ policyId: 'p9', silsonGeneration: 'gen4', riders: [rider('SIL_03', 0)] }),
        policy({ policyId: 'p0', silsonGeneration: 'gen2', startDate: '2012-01-01', riders: [rider('SIL_03', 0)] }),
      ];
      // 한 계약만의 예상액은 평가 단계에서 읽는다(회당 한도 미확인 기준이라 목록에는 나오지 않는다).
      const alone = (p: UnclaimedPolicy) => {
        const ev = evaluatePolicy(p, buildSilsonEvents(v, TODAY), [], v, null, TODAY)[0]!;
        if (!('candidate' in ev)) throw new Error('후보여야 한다');
        return ev.candidate.estimate.amount!;
      };
      const a0 = alone(ps[0]!); // p9(gen4), 작다
      const a9 = alone(ps[1]!); // p0(gen2), 크다
      expect(a0).toBeLessThan(a9);
      const r = findUnclaimed(input({ visits: v, policies: ps }));
      expect(silson(r)).toEqual([]);
      const kept = r.excluded.filter((e) => e.reason === 'silson_not_claimable');
      expect(kept.map((e) => e.policyId)).toEqual(['p9']);
    });
  });

  it('지급 내역이 null 이면 paymentCheck 는 unavailable', () => {
    expect(findUnclaimed(input({ payments: null })).paymentCheck).toBe('unavailable');
    expect(findUnclaimed(input({ payments: [] })).paymentCheck).toBe('checked');
  });

  it('ETC 특약은 보류 항목, 표에 없는 코드는 판정 규칙 없음으로 notEvaluated', () => {
    const r = findUnclaimed(
      input({ policies: [policy({ riders: [rider('HSP_08', 10000), rider('ETC_01', 10000)] })] }),
    );
    expect(r.notEvaluated).toEqual([
      { policyId: 'p1', riderId: 'r-ETC_01', riderName: 'ETC_01', reason: '보류 항목' },
      { policyId: 'p1', riderId: 'r-HSP_08', riderName: 'HSP_08', reason: '판정 규칙 없음' },
    ]);
  });

  it('dataRange 는 진료 최소·최대 날짜', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10' }), visit({ id: 'b', date: '2024-01-02' })];
    expect(findUnclaimed(input({ visits })).dataRange).toEqual({ from: '2024-01-02', to: '2025-03-10' });
    expect(findUnclaimed(input({})).dataRange).toEqual({ from: null, to: null });
  });

  it('기한 임박 후보가 금액 큰 비긴급 후보보다 앞에 온다', () => {
    const visits = [
      visit({ id: 'a', date: '2023-12-20' }), // 기한 2026-12-20 → 임박
      visit({ id: 'b', date: '2025-06-10', coveredSelfPay: 150000, totalCost: 200000 }),
    ];
    const r = findUnclaimed(input({ visits, policies: [policy({ riders: [rider('SIL_03', 0)] })] }));
    expect(r.candidates.length).toBeGreaterThanOrEqual(2);
    expect(r.candidates[0]!.urgent).toBe(true);
    expect(r.candidates[1]!.urgent).toBe(false);
    expect(r.candidates[1]!.estimate.amount!).toBeGreaterThan(r.candidates[0]!.estimate.amount!);
  });

  it('visits 순서를 뒤집고 같은 id 줄을 중복해도 결과가 같다', () => {
    const visits = [
      visit({ id: 'a', date: '2025-03-10' }),
      visit({ id: 'b', date: '2025-04-10', kcd: 'S82.0', diseaseName: '골절' }),
      visit({ id: 'c', date: '2025-05-01', careType: 'inpatient', days: 5, kcd: 'K35.8', providerGrade: 'general' }),
      visit({ id: 'd', date: '2025-06-01', kcd: 'C50.9' }),
    ];
    const policies = [
      policy({ policyId: 'p1', riders: [rider('SIL_03', 0), rider('SIL_01', 0), rider('CAN_01', 1000000), rider('HSP_05', 30000)] }),
      policy({ policyId: 'p2', insurerName: '다라화재', riders: [rider('SIL_03', 0), rider('ETC_01', 1), rider('HSP_08', 1)] }),
    ];
    const a = findUnclaimed(input({ visits, policies }));
    const b = findUnclaimed(input({ visits: [...visits].reverse().concat(visits[1]!), policies }));
    expect(b).toEqual(a);
    expect(a.candidates.length).toBeGreaterThan(0);
  });
});

describe('최종 리뷰 보정', () => {
  const TODAY = '2026-12-07';
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: '가나의원',
    providerGrade: 'clinic',
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 50000,
    coveredSelfPay: 30000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const policy = (o: Partial<UnclaimedPolicy> & { riders: UnclaimedPolicy['riders'] }): UnclaimedPolicy => ({
    policyId: 'p1',
    insurerName: '가나생명',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    ...o,
  });
  const rider = (standardCode: string, amount: number, riderId = `r-${standardCode}`) => ({
    riderId,
    standardCode,
    riderName: standardCode,
    amount,
  });
  const input = (o: Partial<UnclaimedInput>): UnclaimedInput => ({
    today: TODAY,
    visits: [],
    procedures: [],
    policies: [],
    payments: [],
    priorClaims: [],
    dismissedKeys: [],
    ...o,
  });
  const surgery = (date: string, provider: string, name: string): MedicalProcedure => ({
    date,
    provider,
    name,
    level: 'surgery',
  });

  it('수술: 입원 둘째 날 수술은 그 입원 진료 상병으로 원인을 정한다(기관 띄어쓰기 무시)', () => {
    const visits = [
      visit({ id: 'h', date: '2026-03-01', provider: 'A 병원', careType: 'inpatient', days: 5, kcd: 'S82.1', diseaseName: '경골 골절' }),
    ];
    const r = findUnclaimed(
      input({
        visits,
        procedures: [surgery('2026-03-02', 'A병원', '경골 관혈적 정복술')],
        policies: [policy({ riders: [rider('SRG_04', 500_000), rider('SRG_12', 300_000)] })],
      }),
    );
    const srg = r.candidates.filter((c) => c.standardCode.startsWith('SRG_'));
    expect(srg.map((c) => c.standardCode)).toEqual(['SRG_12']);
    expect(srg[0]).toMatchObject({ tier: 'needs_check', event: { date: '2026-03-02', kcd: 'S82.1' } });
  });

  it('수술: 진료 상병을 못 찾으면 질병·상해 수술비 모두 확인 필요', () => {
    const r = findUnclaimed(
      input({
        procedures: [surgery('2026-03-02', 'A병원', '관혈적 정복술')],
        policies: [policy({ riders: [rider('SRG_04', 500_000), rider('SRG_12', 300_000)] })],
      }),
    );
    const srg = r.candidates.filter((c) => c.standardCode.startsWith('SRG_'));
    expect(srg.map((c) => c.standardCode).sort()).toEqual(['SRG_04', 'SRG_12']);
    for (const c of srg) {
      expect(c.tier).toBe('needs_check');
      expect(c.checks).toContain('질병·상해 구분 확인(상병 없음)');
    }
  });

  it('같은 날 같은 기관 수술 2건은 특약마다 후보 1건이고 합계가 두 배가 아니다', () => {
    const r = findUnclaimed(
      input({
        visits: [visit({ id: 's', date: '2025-04-01', kcd: 'K35.8' })],
        procedures: [surgery('2025-04-01', '가나의원', '충수절제술'), surgery('2025-04-01', '가나 의원', '복강경 유착박리술')],
        policies: [policy({ riders: [rider('SRG_04', 500_000)] })],
      }),
    );
    const srg = r.candidates.filter((c) => c.standardCode === 'SRG_04');
    expect(srg).toHaveLength(1);
    expect(srg[0]!.reasons.join(' ')).toContain('충수절제술');
    expect(srg[0]!.reasons.join(' ')).toContain('복강경 유착박리술');
    expect(r.totals.needsCheck).toBe(500_000);
  });

  it('정액 후보 key 는 policyId|코드|사건일|기관|riderId, 같은 코드 특약 2개도 겹치지 않는다', () => {
    const visits = [
      visit({ id: 'a', date: '2025-03-10' }),
      visit({ id: 's', date: '2025-04-01', kcd: 'K35.8', careType: 'inpatient', days: 3 }),
      visit({ id: 'c', date: '2025-06-01', kcd: 'C50.9' }),
      visit({ id: 'f', date: '2025-07-01', kcd: 'S82.0' }),
    ];
    const r = findUnclaimed(
      input({
        visits,
        procedures: [surgery('2025-04-01', '가나의원', '충수절제술'), surgery('2025-04-01', '가나의원', '배액술')],
        policies: [
          policy({
            riders: [
              rider('SIL_03', 0),
              rider('SRG_04', 500_000, 'r-a'),
              rider('SRG_04', 300_000, 'r-b'),
              rider('HSP_05', 30_000),
              rider('CAN_01', 1_000_000),
              rider('INJ_03', 100_000),
            ],
          }),
        ],
      }),
    );
    const keys = r.candidates.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('p1|SRG_04|2025-04-01|가나의원|r-a');
    expect(keys).toContain('p1|SRG_04|2025-04-01|가나의원|r-b');
    expect(keys).toContain('p1|SILSON|2025-03-10|가나의원');
  });

  it('진단 기한은 진단일 기준: 입원 진단 뒤 추적 외래가 있어도 기한이 늘지 않는다', () => {
    const visits = [
      visit({ id: 'c1', date: '2022-01-10', kcd: 'C16.9', careType: 'inpatient', days: 10 }),
      visit({ id: 'c2', date: '2025-05-01', kcd: 'C16.9' }),
    ];
    const r = findUnclaimed(
      input({ visits, policies: [policy({ startDate: '2020-01-01', riders: [rider('CAN_01', 30_000_000)] })] }),
    );
    expect(r.candidates.filter((c) => c.standardCode === 'CAN_01')).toEqual([]);
    expect(r.excluded.find((x) => x.standardCode === 'CAN_01')).toMatchObject({ reason: 'expired' });
  });

  it('진단 후보의 사건 기간은 진단 진료 자기 기간이다(지급 대조용)', () => {
    const visits = [
      visit({ id: 'c1', date: '2025-01-10', kcd: 'C16.9', careType: 'inpatient', days: 5 }),
      visit({ id: 'c2', date: '2025-08-01', kcd: 'C16.9' }),
    ];
    const r = findUnclaimed(
      input({ visits, policies: [policy({ startDate: '2020-01-01', riders: [rider('CAN_01', 30_000_000)] })] }),
    );
    const c = r.candidates.find((x) => x.standardCode === 'CAN_01')!;
    expect(c.event).toMatchObject({ date: '2025-01-10', endDate: '2025-01-14' });
    expect(c.deadline).toBe('2028-01-10');
  });

  it('대상 아님으로 뺀 금액 없는 외래 묶음은 첫 진료가 시효를 넘겨도 다시 나오지 않는다', () => {
    const mk = (id: string, date: string) =>
      visit({ id, date, provider: '가나정형외과', kcd: 'M54.5', coveredSelfPay: null, totalCost: 30000 });
    const visits = [mk('a', '2023-12-10'), mk('b', '2023-12-30')];
    const policies = [policy({ riders: [rider('SIL_03', 0)] })];
    const first = findUnclaimed(input({ visits, policies }));
    const sil = first.excluded.filter((e) => e.reason === 'silson_not_claimable');
    expect(sil).toHaveLength(1);
    const key = sil[0]!.key;
    const later = findUnclaimed(input({ today: '2026-12-25', visits, policies, dismissedKeys: [key] }));
    expect(later.candidates.filter((c) => c.standardCode === 'SILSON')).toEqual([]);
    expect(later.excluded.find((x) => x.key === key)).toMatchObject({ reason: 'dismissed' });
  });

  it('실손 묶음의 첫 진료가 시효를 넘겨도 뒤 진료가 시효 안이면 묶음은 만료가 아니다(R2)', () => {
    const mk = (id: string, date: string) =>
      visit({ id, date, provider: '가나정형외과', kcd: 'M54.5', coveredSelfPay: null, totalCost: 30000 });
    const r = findUnclaimed(
      input({ visits: [mk('old', '2023-11-20'), mk('a', '2023-12-10')], policies: [policy({ riders: [rider('SIL_03', 0)] })] }),
    );
    // 금액 없는 묶음이라 청구 가능은 아니지만, 만료(expired)가 아니라 청구 가능이 아님으로 남아야 한다.
    expect(r.excluded.filter((e) => e.standardCode === 'SILSON')).toEqual([
      expect.objectContaining({ key: 'p1|SILSON|2023-11-20|가나정형외과', reason: 'silson_not_claimable' }),
    ]);
  });

  it('R14: 제왕절개(O82.0) 수술·입원은 질병수술비·질병입원일당 모두 확인 필요', () => {
    const r = findUnclaimed(
      input({
        visits: [visit({ id: 'o', date: '2025-05-01', kcd: 'O82.0', diseaseName: '제왕절개 분만', careType: 'inpatient', days: 5 })],
        procedures: [surgery('2025-05-01', '가나의원', '제왕절개술')],
        policies: [policy({ riders: [rider('SRG_04', 500_000), rider('HSP_05', 30_000)] })],
      }),
    );
    for (const code of ['SRG_04', 'HSP_05']) {
      const c = r.candidates.find((x) => x.standardCode === code)!;
      expect(c.tier).toBe('needs_check');
      expect(c.checks).toContain('약관상 보장 제외일 수 있음');
    }
  });

  it('R14: 우울증(F32) 30일 입원은 질병입원일당 확인 필요', () => {
    const r = findUnclaimed(
      input({
        visits: [visit({ id: 'f', date: '2025-05-01', kcd: 'F32.9', diseaseName: '우울에피소드', careType: 'inpatient', days: 30 })],
        policies: [policy({ riders: [rider('HSP_05', 30_000)] })],
      }),
    );
    const c = r.candidates.find((x) => x.standardCode === 'HSP_05')!;
    expect(c.tier).toBe('needs_check');
    expect(c.checks).toContain('약관상 보장 제외일 수 있음');
  });

  it('R15: 가입 전 같은 병 진료가 있으면 수술비·입원일당 확인 필요', () => {
    const procedures = [surgery('2025-05-01', '가나의원', '충수절제술')];
    const riders = [rider('SRG_04', 500_000), rider('HSP_05', 30_000)];
    const stay = visit({ id: 'h', date: '2025-05-01', kcd: 'K35.8', careType: 'inpatient', days: 5 });
    const before = findUnclaimed(
      input({ visits: [visit({ id: 'k', date: '2021-06-01', kcd: 'K35.3' }), stay], procedures, policies: [policy({ riders })] }),
    );
    for (const code of ['SRG_04', 'HSP_05']) {
      const c = before.candidates.find((x) => x.standardCode === code)!;
      expect(c.tier).toBe('needs_check');
      expect(c.checks).toContain('가입 전 같은 병 진료 기록');
    }
    const clean = findUnclaimed(input({ visits: [stay], procedures, policies: [policy({ riders })] }));
    expect(clean.candidates.filter((x) => x.standardCode !== 'SILSON').every((x) => x.tier === 'needs_check')).toBe(true);
  });

  it('R17: 질병수술비(SRG_01) 제외 수술은 조용히 버리지 않고 excluded 에 남긴다', () => {
    const r = findUnclaimed(
      input({
        visits: [visit({ id: 's', date: '2025-04-01', kcd: 'H25.9' })],
        procedures: [surgery('2025-04-01', '가나의원', '백내장 수술')],
        policies: [policy({ riders: [rider('SRG_01', 500_000)] })],
      }),
    );
    expect(r.candidates.filter((c) => c.standardCode === 'SRG_01')).toEqual([]);
    expect(r.excluded.filter((x) => x.standardCode === 'SRG_01')).toEqual([
      expect.objectContaining({ reason: 'rider_excluded_name', detail: '백내장·대장용종 등 제외 수술' }),
    ]);
  });

  it('R17: 원인에 맞는 실손 담보가 없으면 no_rider 로 남기고, 실손이 아예 없는 계약은 남기지 않는다', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10' })];
    const r = findUnclaimed(input({ visits, policies: [policy({ riders: [rider('SIL_01', 0)] })] }));
    expect(r.excluded).toEqual([
      expect.objectContaining({ key: 'p1|SILSON|2025-03-10|가나의원', reason: 'no_rider', detail: '해당 원인(질병) 실손 담보 없음' }),
    ]);
    const none = findUnclaimed(input({ visits, policies: [policy({ riders: [rider('HSP_05', 30_000)] })] }));
    expect(none.excluded).toEqual([]);
  });

  it('R17: 최소 공제가 미확인 값이면 below_deductible 사유에 (미확인 기준)을 붙인다', () => {
    const visits = [visit({ id: 'a', date: '2025-03-10', coveredSelfPay: null, totalCost: 5000 })];
    const gen3 = findUnclaimed(
      input({ visits, policies: [policy({ startDate: '2018-01-01', silsonGeneration: 'gen3', riders: [rider('SIL_03', 0)] })] }),
    );
    expect(gen3.excluded[0]).toMatchObject({ reason: 'below_deductible' });
    expect(gen3.excluded[0]!.detail).toContain('(미확인 기준)');
    const gen4 = findUnclaimed(input({ visits, policies: [policy({ riders: [rider('SIL_03', 0)] })] }));
    expect(gen4.excluded[0]).toMatchObject({ reason: 'below_deductible' });
    expect(gen4.excluded[0]!.detail).not.toContain('미확인');
  });
});

describe('남은 리뷰 보정(R18·R19)', () => {
  const TODAY = '2026-12-07';
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: 'A병원',
    providerGrade: 'hospital',
    careType: 'outpatient',
    days: 1,
    kcd: 'J00',
    diseaseName: '감기',
    medicine: '양방',
    totalCost: 50000,
    coveredSelfPay: 30000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const policy = (riders: UnclaimedPolicy['riders']): UnclaimedPolicy => ({
    policyId: 'p1',
    insurerName: '가나생명',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    riders,
  });
  const rider = (standardCode: string, amount: number) => ({
    riderId: `r-${standardCode}`,
    standardCode,
    riderName: standardCode,
    amount,
  });
  const input = (o: Partial<UnclaimedInput>): UnclaimedInput => ({
    today: TODAY,
    visits: [],
    procedures: [],
    policies: [],
    payments: [],
    priorClaims: [],
    dismissedKeys: [],
    ...o,
  });
  const surgery = (date: string, name: string): MedicalProcedure => ({ date, provider: 'A병원', name, level: 'surgery' });
  const unique = (keys: readonly string[]) => expect(new Set(keys).size).toBe(keys.length);

  it('R18: 여러 날 외래 줄은 다른 날 수술의 원인이 되지 않는다', () => {
    const r = findUnclaimed(
      input({
        visits: [
          visit({ id: 'o', date: '2026-03-04', days: 3, kcd: 'S80.0', diseaseName: '무릎 타박상' }),
          visit({ id: 'h', date: '2026-03-05', careType: 'inpatient', days: 4, kcd: 'K35.8', diseaseName: '충수염' }),
        ],
        procedures: [surgery('2026-03-06', '충수절제술')],
        policies: [policy([rider('SRG_04', 500_000), rider('SRG_12', 300_000)])],
      }),
    );
    const srg = r.candidates.filter((c) => c.standardCode.startsWith('SRG_'));
    expect(srg.map((c) => [c.standardCode, c.event.kcd])).toEqual([['SRG_04', 'K35.8']]);
  });

  it('R18: 수술 날을 덮는 진료 상병이 질병·상해로 엇갈리면 원인 모름(둘 다 확인 필요)', () => {
    const r = findUnclaimed(
      input({
        visits: [
          visit({ id: 'e', date: '2026-03-06', kcd: 'S80.0', diseaseName: '무릎 타박상' }),
          visit({ id: 'h', date: '2026-03-05', careType: 'inpatient', days: 4, kcd: 'K35.8', diseaseName: '충수염' }),
        ],
        procedures: [surgery('2026-03-06', '충수절제술')],
        policies: [policy([rider('SRG_04', 500_000), rider('SRG_12', 300_000)])],
      }),
    );
    const srg = r.candidates.filter((c) => c.standardCode.startsWith('SRG_'));
    expect(srg.map((c) => c.standardCode).sort()).toEqual(['SRG_04', 'SRG_12']);
    for (const c of srg) {
      expect(c.tier).toBe('needs_check');
      expect(c.checks).toContain('질병·상해 구분 확인(상병 엇갈림)');
    }
  });

  it('R19: 같은 날·같은 기관 골절 부위 2개는 골절진단비 후보 1건', () => {
    const r = findUnclaimed(
      input({
        visits: [
          visit({ id: 'a', date: '2025-03-04', kcd: 'S52.5', diseaseName: '요골 골절' }),
          visit({ id: 'b', date: '2025-03-04', provider: 'A 병원', kcd: 'S82.0', diseaseName: '슬개골 골절' }),
        ],
        policies: [policy([rider('INJ_03', 300_000)])],
      }),
    );
    const inj = r.candidates.filter((c) => c.standardCode === 'INJ_03');
    expect(inj).toHaveLength(1);
    expect(inj[0]!.event.visitIds.sort()).toEqual(['a', 'b']);
    unique(r.candidates.map((c) => c.key));
    expect(r.totals.needsCheck).toBe(300_000);
  });

  it('R19: 같은 날 시작한 같은 기관 입원 2줄은 입원일당 후보 1건, 긴 쪽 일수, 확인 필요', () => {
    const r = findUnclaimed(
      input({
        visits: [
          visit({ id: 'h1', date: '2025-05-01', careType: 'inpatient', days: 5, kcd: 'K35.8', totalCost: 900000 }),
          visit({ id: 'h2', date: '2025-05-01', provider: 'A 병원', careType: 'inpatient', days: 3, kcd: 'K35.8', totalCost: 400000 }),
        ],
        policies: [policy([rider('HSP_05', 30_000)])],
      }),
    );
    const hsp = r.candidates.filter((c) => c.standardCode === 'HSP_05');
    expect(hsp).toHaveLength(1);
    expect(hsp[0]).toMatchObject({ tier: 'needs_check', estimate: { amount: 150_000 }, event: { endDate: '2025-05-05', days: 5 } });
    expect(hsp[0]!.checks).toContain('같은 날 시작한 입원 기록 여러 줄(입원일수 확인)');
    unique(r.candidates.map((c) => c.key));
    expect(r.totals.claimable).toBe(0);
  });
});

describe('정액은 확인 필요(정액 지급내역 조회 불가)', () => {
  const TODAY = '2026-12-07';
  const visit = (o: Partial<MedicalVisit> & { id: string; date: string }): MedicalVisit => ({
    provider: 'A병원',
    providerGrade: 'hospital',
    careType: 'outpatient',
    days: 1,
    kcd: 'K35.8',
    diseaseName: '충수염',
    medicine: '양방',
    totalCost: 900000,
    coveredSelfPay: 300000,
    nonCoveredSelfPay: null,
    source: 'manual',
    ...o,
  });
  const policy = (riders: UnclaimedPolicy['riders']): UnclaimedPolicy => ({
    policyId: 'p1',
    insurerName: '가나손해보험',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    riders,
  });
  const rider = (standardCode: string, amount: number) => ({
    riderId: `r-${standardCode}`,
    standardCode,
    riderName: standardCode,
    amount,
  });
  const run = (payments: PaidRecord[] | null, riders: UnclaimedPolicy['riders']) =>
    findUnclaimed({
      today: TODAY,
      visits: [visit({ id: 'h', date: '2025-05-01', careType: 'inpatient', days: 5 })],
      procedures: [{ date: '2025-05-02', provider: 'A병원', name: '충수절제술', level: 'surgery' }],
      policies: [policy(riders)],
      payments,
      priorClaims: [],
      dismissedKeys: [],
    });

  it('계약 기간 중 사고로 받을 조건을 채운 정액 후보는 확인 필요(지급 여부를 조회할 수 없어서)', () => {
    const r = run([], [rider('SRG_04', 500_000), rider('HSP_05', 30_000)]);
    const tiers = Object.fromEntries(r.candidates.map((c) => [c.standardCode, c.tier]));
    expect(tiers).toEqual({ SRG_04: 'needs_check', HSP_05: 'needs_check' });
    expect(r.totals).toEqual({ claimable: 0, needsCheck: 650_000 });
  });

  it('실손은 지급내역을 대조했으면 청구 가능, 지급내역이 없으면 목록에 내지 않는다', () => {
    expect(run([], [rider('SIL_03', 0)]).candidates[0]!.tier).toBe('claimable');
    expect(run(null, [rider('SIL_03', 0)]).candidates).toEqual([]);
  });

  it('정액은 확인할 것이 있어도 확인 필요 하나로 내고 확인할 것은 checks 에 남긴다', () => {
    const r = findUnclaimed({
      today: TODAY,
      visits: [visit({ id: 'h', date: '2025-05-01', careType: 'inpatient', days: 5, kcd: 'O82.0', diseaseName: '제왕절개' })],
      procedures: [],
      policies: [policy([rider('HSP_05', 30_000)])],
      payments: [],
      priorClaims: [],
      dismissedKeys: [],
    });
    expect(r.candidates[0]!.tier).toBe('needs_check');
    expect(r.candidates[0]!.checks).toContain('약관상 보장 제외일 수 있음');
  });
});

describe('실손 지급 내역은 실손 후보에만 대조한다', () => {
  const pol = (riders: UnclaimedPolicy['riders']): UnclaimedPolicy => ({
    policyId: 'p1',
    insurerName: '현대해상',
    productName: '테스트보험',
    startDate: '2022-01-01',
    endDate: null,
    silsonGeneration: 'gen4',
    riders,
  });
  const visits: MedicalVisit[] = [
    {
      id: 'h',
      date: '2025-03-10',
      provider: '가나병원',
      providerGrade: 'hospital',
      careType: 'inpatient',
      days: 5,
      kcd: 'K35.8',
      diseaseName: '충수염',
      medicine: '양방',
      totalCost: 2_000_000,
      coveredSelfPay: 400_000,
      nonCoveredSelfPay: null,
      source: 'manual',
    },
  ];
  const run = (payments: PaidRecord[], riders: UnclaimedPolicy['riders']) =>
    findUnclaimed({ today: '2026-12-07', visits, procedures: [], policies: [pol(riders)], payments, priorClaims: [], dismissedKeys: [] });
  const silsonPaid: PaidRecord = { insurerName: '현대해상화재보험(주)', accidentDate: '2025-03-10', paidDate: '2025-04-01', amount: 30_000, description: '' };

  it('실손만 청구했을 수 있으니 같은 사고 실손 지급이 있어도 정액 후보는 확인 필요 그대로, 근거에 참고로 남긴다', () => {
    const r = run([{ ...silsonPaid, amount: 150_000 }], [{ riderId: 'r-hsp', standardCode: 'HSP_05', riderName: '질병입원일당', amount: 30_000 }]);
    const c = r.candidates.find((x) => x.standardCode === 'HSP_05')!;
    expect(c.tier).toBe('needs_check');
    expect(c.checks).toEqual([]);
    expect(c.reasons).toContain('같은 사고로 실손 지급 있음(2025-04-01) — 정액 청구 여부는 따로 확인');
  });

  it('정액만 청구했을 수 있으니 실손 지급이 없으면 실손 후보는 청구 가능', () => {
    const r = run([], [{ riderId: 'r-sil', standardCode: 'SIL_03', riderName: '질병실손', amount: 0 }]);
    expect(r.candidates.find((x) => x.standardCode === 'SILSON')!.tier).toBe('claimable');
  });

  it('같은 사고 실손 지급이 있으면 실손은 청구 가능 목록에 내지 않는다', () => {
    const r = run([silsonPaid], [{ riderId: 'r-sil', standardCode: 'SIL_03', riderName: '질병실손', amount: 0 }]);
    expect(r.candidates.find((x) => x.standardCode === 'SILSON')).toBeUndefined();
    expect(r.excluded.find((x) => x.standardCode === 'SILSON')!.reason).toBe('silson_not_claimable');
  });
});

describe('실손은 청구 가능만 보여 준다', () => {
  const visits: MedicalVisit[] = [
    {
      id: 'h',
      date: '2025-03-10',
      provider: '가나병원',
      providerGrade: 'hospital',
      careType: 'inpatient',
      days: 5,
      kcd: 'K35.8',
      diseaseName: '충수염',
      medicine: '양방',
      totalCost: 2_000_000,
      coveredSelfPay: 400_000,
      nonCoveredSelfPay: null,
      source: 'manual',
    },
  ];
  const run = (payments: PaidRecord[] | null) =>
    findUnclaimed({
      today: '2026-12-07',
      visits,
      procedures: [],
      policies: [
        {
          policyId: 'p1',
          insurerName: '현대해상',
          productName: '테스트보험',
          startDate: '2022-01-01',
          endDate: null,
          silsonGeneration: 'gen4',
          riders: [
            { riderId: 'r-sil', standardCode: 'SIL_03', riderName: '질병실손', amount: 0 },
            { riderId: 'r-hsp', standardCode: 'HSP_05', riderName: '질병입원일당', amount: 30_000 },
          ],
        },
      ],
      payments,
      priorClaims: [],
      dismissedKeys: [],
    });

  it('같은 사고 실손 지급이 있으면 목록에서 빼고 이유를 남긴다', () => {
    const r = run([{ insurerName: '현대해상', accidentDate: '2025-03-10', paidDate: '2025-04-01', amount: 300_000, description: '' }]);
    expect(r.candidates.map((c) => c.standardCode)).toEqual(['HSP_05']);
    const ex = r.excluded.find((e) => e.standardCode === 'SILSON')!;
    expect(ex.reason).toBe('silson_not_claimable');
    expect(ex.detail).toContain('실손 지급 있음');
  });

  it('지급 내역을 받지 못했으면 실손은 청구 가능을 알 수 없어 목록에서 뺀다', () => {
    const r = run(null);
    expect(r.candidates.map((c) => c.standardCode)).toEqual(['HSP_05']);
    expect(r.excluded.find((e) => e.standardCode === 'SILSON')).toMatchObject({
      reason: 'silson_not_claimable',
      detail: '실손 지급 내역을 받지 못해 청구 여부를 알 수 없음',
    });
  });

  it('후보는 실손 청구 가능과 정액 확인 필요뿐, 합계도 둘로', () => {
    const r = run([]);
    expect(r.candidates.map((c) => [c.standardCode, c.tier]).sort()).toEqual([
      ['HSP_05', 'needs_check'],
      ['SILSON', 'claimable'],
    ]);
    expect(Object.keys(r.totals).sort()).toEqual(['claimable', 'needsCheck']);
  });
});

describe('사용자 기준 예시(2026-12-08)', () => {
  const run = (surgeryDate: string) =>
    findUnclaimed({
      today: '2026-12-08',
      visits: [
        {
          id: 'v',
          date: surgeryDate,
          provider: '가나병원',
          providerGrade: 'hospital',
          careType: 'inpatient',
          days: 3,
          kcd: 'K80.2',
          diseaseName: '담석',
          medicine: '양방',
          totalCost: 3_000_000,
          coveredSelfPay: 600_000,
          nonCoveredSelfPay: null,
          source: 'manual',
        },
      ],
      procedures: [{ date: surgeryDate, provider: '가나병원', name: '복강경 담낭절제술', level: 'surgery' }],
      policies: [
        {
          policyId: 'p1',
          insurerName: '가나손해보험',
          productName: '테스트보험',
          startDate: '2023-03-01',
          endDate: null,
          silsonGeneration: 'gen4',
          riders: [{ riderId: 'r', standardCode: 'SRG_04', riderName: '질병수술비', amount: 1_000_000 }],
        },
      ],
      payments: [],
      priorClaims: [],
      dismissedKeys: [],
    });

  it('질병수술비 특약 가입 뒤 질병 수술 기록이 있으면 확인 필요', () => {
    const r = run('2024-05-15');
    expect(r.candidates.map((c) => [c.standardCode, c.tier])).toEqual([['SRG_04', 'needs_check']]);
  });

  it('수술일부터 3년(소멸시효)이 지났으면 보여 주지 않고 기한 지남으로 남긴다', () => {
    const r = run('2023-05-15');
    expect(r.candidates).toEqual([]);
    expect(r.excluded).toEqual([expect.objectContaining({ standardCode: 'SRG_04', reason: 'expired' })]);
  });
});
