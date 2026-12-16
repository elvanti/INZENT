import { describe, expect, it } from 'vitest';
import { createCoverageMatcher } from '../src/coverage-analysis/match.js';
import { SAMPLE_COVERAGE_MASTER } from '../src/coverage-analysis/master-sample.js';
import {
  findUnclaimed,
  fromCodefCredit4u,
  tidyPolicies,
  lacksSilsonPeriods,
  codefHiraHistory,
  fromCodefHira,
  normalizeInsurerName,
  type CodefCredit4uData,
  type CodefHiraData,
  type MedicalVisit,
} from '../src/unclaimed/index.js';

const line = (o: Partial<NonNullable<CodefHiraData['resBasicTreatList']>[number]> = {}) => ({
  resTreatStartDate: '20250310',
  resHospitalName: '가나병원',
  resTreatType: '입원',
  resDiseaseCode: 'K80.2',
  resDiseaseName: '담석',
  resVisitDays: '5',
  resTotalAmount: '3,000,000',
  resPublicCharge: '2400000',
  resDeductibleAmt: '600000',
  ...o,
});
const range = { from: '2023-01-01', to: '2025-12-31' };

describe('fromCodefHira', () => {
  it('기본진료 줄을 진료로 바꾼다', () => {
    const { visits, dataRange } = fromCodefHira({ resBasicTreatList: [line()] }, range);
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({
      date: '2025-03-10',
      careType: 'inpatient',
      days: 5,
      kcd: 'K80.2',
      totalCost: 3000000,
      coveredSelfPay: 600000,
      nonCoveredSelfPay: null,
      source: 'hira',
      providerGrade: 'tertiary', // 이름으로 정한 보수적 등급
    });
    expect(dataRange).toEqual(range);
  });

  it('약국은 pharmacy, 외래는 outpatient', () => {
    const { visits } = fromCodefHira(
      { resBasicTreatList: [line({ resHospitalName: '온누리약국' }), line({ resTreatType: '외래', resTreatStartDate: '20250401' })] },
      range,
    );
    expect(visits.map((v) => v.careType)).toEqual(['pharmacy', 'outpatient']);
  });

  it('상병코드가 비었거나 가려졌으면 kcd 는 null', () => {
    const { visits } = fromCodefHira(
      { resBasicTreatList: [line({ resDiseaseCode: '' }), line({ resDiseaseCode: 'AA****', resTreatStartDate: '20250311' }), line({ resDiseaseCode: undefined, resTreatStartDate: '20250312' })] },
      range,
    );
    expect(visits.map((v) => v.kcd)).toEqual([null, null, null]);
  });

  it('빈 금액 문자열은 null', () => {
    const { visits } = fromCodefHira({ resBasicTreatList: [line({ resTotalAmount: '', resDeductibleAmt: '' })] }, range);
    expect(visits[0]).toMatchObject({ totalCost: null, coveredSelfPay: null });
  });

  it('세부진료는 수술만 남기고 같은 날·기관·이름은 합친다', () => {
    const d = { resTreatStartDate: '20250310', resHospitalName: '가나병원', resTreatType: '처치 및 수술' };
    const { procedures } = fromCodefHira(
      {
        resDetailTreatList: [
          { ...d, resCodeName: '복강경하 담낭절제술' },
          { ...d, resCodeName: '복강경하 담낭절제술' },
          { ...d, resCodeName: '주사료' },
          { ...d, resTreatType: '검사', resCodeName: '혈액검사' },
        ],
      },
      range,
    );
    expect(procedures).toEqual([
      { date: '2025-03-10', provider: '가나병원', name: '복강경하 담낭절제술', level: 'surgery' },
    ]);
  });

  it('배열 입력은 합친다', () => {
    const { visits } = fromCodefHira(
      [{ resBasicTreatList: [line()] }, { resBasicTreatList: [line({ resTreatStartDate: '20250501' })] }],
      range,
    );
    expect(visits.map((v) => v.date)).toEqual(['2025-03-10', '2025-05-01']);
    expect(new Set(visits.map((v) => v.id)).size).toBe(2);
  });
});

describe('fromCodefCredit4u', () => {
  const matcher = createCoverageMatcher(SAMPLE_COVERAGE_MASTER);
  const cover = (o: Record<string, string> = {}) => ({
    resInsuredPerson: '홍*동',
    resCoverageName: '질병수술비',
    resCoverageAmount: '1,000,000',
    resAgreementType: '특약',
    resCoverageStatus: '정상',
    ...o,
  });
  const flat = (o: Record<string, unknown> = {}) => ({
    resCompanyNm: '가나손해보험',
    resPolicyNumber: '12****',
    resInsuranceName: '테스트건강',
    commStartDate: '20230301',
    commEndDate: '20991231',
    resContractStatus: '정상',
    resCoverageLists: [cover()],
    ...o,
  });
  const silsonCover = (o: Record<string, string> = {}) => ({
    commStartDate: '20200101',
    commEndDate: '20240101',
    resType: '급여',
    resCoverageName: '질병입원의료비',
    resCoverageAmount: '30,000,000',
    resCoverageStatus: '정상',
    ...o,
  });
  const silson = (o: Record<string, unknown> = {}) => ({
    resCompanyNm: '가나손해보험',
    resPolicyNumber: '98****',
    resInsuranceName: '테스트실손',
    resContractStatus: '정상',
    resInsuredPerson: '홍*동',
    resCoverageLists: [
      silsonCover({ resCoverageName: '상해입원의료비', resCoverageAmount: '50,000,000' }),
      silsonCover({ commEndDate: '종신' }),
    ],
    ...o,
  });
  const run = (d: CodefCredit4uData) => fromCodefCredit4u(d, matcher, '홍길동');
  it('실손 특약의 순서가 바뀌고 중간에 다른 보장이 끼어도 기간이 같은 특약을 찾는다', () => {
    const a = silsonCover({ resCoverageStatus: '실효' });
    const b = silsonCover({ commStartDate: '20230101' });
    const ids = (resCoverageLists: object[]) =>
      run({ resActualLossContractList: [silson({ resCoverageLists })] }).policies[0]!.riders.map((r) => r.riderId);
    const [first, second] = ids([a, b]);
    expect(first).not.toBe(second);
    expect(ids([b, silsonCover({ resCoverageName: '상해입원의료비' }), a])).toEqual([
      second,
      expect.any(String),
      first,
    ]);
  });
  it('순번만 있는 구형 특약과 동일한 중복 특약은 다른 제출본에서 결정을 가져오지 않는다', () => {
    const policy = run({ resFlatRateContractList: [flat({ resCoverageLists: [cover(), cover()] })] }).policies[0]!;
    for (const p of [policy, { ...policy, riders: [{ ...policy.riders[0]!, riderId: policy.policyId + '#1' }] }]) {
      const key = (id: string) => tidyPolicies([p], id)[0]!.riders[0]!.riderId;
      expect(key('a')).not.toBe(key('b'));
      expect(key('a')).not.toBe(p.riders[0]!.riderId);
    }
  });

  it('정액 계약과 특약을 바꾼다', () => {
    expect(matcher.match('특약', '질병수술비')?.standardCode).toBe('SRG_04');
    const { policies, payments, skipped } = run({ resFlatRateContractList: [flat()] });
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({
      insurerName: normalizeInsurerName('가나손해보험'),
      productName: '테스트건강',
      startDate: '2023-03-01',
      endDate: '2099-12-31',
      silsonGeneration: null,
    });
    expect(policies[0]!.riders).toMatchObject([{ standardCode: 'SRG_04', amount: 1000000, riderName: '질병수술비' }]);
    expect(payments).toBeNull();
    expect(skipped).toEqual({ notInsured: 0, unmatchedRiders: 0 });
  });

  it('종신이면 종료일 null', () => {
    const { policies } = run({ resFlatRateContractList: [flat({ commEndDate: '종신' })] });
    expect(policies.map((p) => p.endDate)).toEqual([null]);
  });

  // 내보험다보여 종료일은 만기일이고 해지일은 오지 않는다. 해지·실효 계약도 살아 있던 동안의 사고는 보장되므로
  // 빼지 않고 상태를 달아 둔다(화면이 따로 모아 해지일 확인을 묻는다)
  it('정상이 아닌 계약·보장도 판정에 넣고 상태를 달아 둔다(정액·실손)', () => {
    const { policies, skipped } = run({
      resFlatRateContractList: [
        flat(),
        flat({ resPolicyNumber: '34****', resContractStatus: '해지' }),
        flat({ resPolicyNumber: '78****', resCoverageLists: [cover(), cover({ resCoverageName: '상해수술비', resCoverageStatus: '소멸' })] }),
      ],
      resActualLossContractList: [silson({ resContractStatus: '실효' })],
    });
    expect(policies.map((p) => p.status ?? null)).toEqual([null, '해지', null, '실효']);
    expect(policies[2]!.riders.map((r) => [r.riderName, r.status ?? null])).toEqual([
      ['질병수술비', null],
      ['상해수술비', '소멸'],
    ]);
    expect(skipped).toEqual({ notInsured: 0, unmatchedRiders: 0 });
  });

  it('못 맞춘 특약은 빼고 센다', () => {
    const { policies, skipped } = run({
      resFlatRateContractList: [flat({ resCoverageLists: [cover(), cover({ resCoverageName: '알수없는보장xyz' })] })],
    });
    expect(policies[0]!.riders).toHaveLength(1);
    expect(skipped.unmatchedRiders).toBe(1);
  });

  it('피보험자가 다른 보장은 빼고, 남는 특약이 없으면 계약을 센다', () => {
    const { policies, skipped } = run({
      resFlatRateContractList: [
        flat({ resCoverageLists: [cover(), cover({ resInsuredPerson: '김*수' })] }),
        flat({ resPolicyNumber: '56****', resCoverageLists: [cover({ resInsuredPerson: '홍*순' })] }),
        flat({ resPolicyNumber: '78****', resCoverageLists: [cover({ resInsuredPerson: '홍*' })] }),
      ],
    });
    expect(policies).toHaveLength(1);
    expect(policies[0]!.riders).toHaveLength(1);
    expect(skipped.notInsured).toBe(2);
  });

  it('실손 계약은 상해 SIL_01, 그 밖은 SIL_03, 날짜는 보장에서 모은다', () => {
    const { policies } = run({ resActualLossContractList: [silson()] });
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({ startDate: '2020-01-01', endDate: null, silsonGeneration: null });
    expect(policies[0]!.riders.map((r) => [r.standardCode, r.amount])).toEqual([
      ['SIL_01', 50000000],
      ['SIL_03', 30000000],
    ]);
  });

  it('실손 종료일은 가장 늦은 보장 종료일', () => {
    const { policies } = run({
      resActualLossContractList: [
        silson({
          resCoverageLists: [
            silsonCover(),
            silsonCover({ commStartDate: '20210101', commEndDate: '20250101' }),
          ],
        }),
      ],
    });
    expect(policies[0]).toMatchObject({ startDate: '2020-01-01', endDate: '2025-01-01' });
  });

  it('가려진 증권번호·같은 회사·같은 가입일 계약이 둘이면 상품명으로 가른다(안 겹치는 계약 id 는 그대로)', () => {
    const { policies } = run({
      resFlatRateContractList: [flat(), flat({ resInsuranceName: '테스트암' }), flat({ resPolicyNumber: '34****' })],
    });
    const ids = policies.map((p) => p.policyId);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([
      'credit4u:가나손해보험|12****|2023-03-01|테스트건강',
      'credit4u:가나손해보험|12****|2023-03-01|테스트암',
      'credit4u:가나손해보험|34****|2023-03-01',
    ]);
    expect(policies[0]!.riders[0]!.riderId.startsWith(policies[0]!.policyId+'#v2:')).toBe(true);
    // 상품명까지 같으면 만기·보험료로 가르고, 응답 순서가 바뀌어도 같은 계약은 같은 id
    const a = flat({ commEndDate: '20401231', resPremium: '30,000' });
    const b = flat({ commEndDate: '20991231', resPremium: '50,000', resCoverageLists: [cover({ resCoverageName: '질병입원일당' })] });
    const idOf = (list: ReturnType<typeof flat>[]) =>
      new Map(run({ resFlatRateContractList: list }).policies.map((p) => [p.riders[0]!.riderName, p.policyId]));
    const ab = idOf([a, b]);
    expect(new Set(ab.values()).size).toBe(2);
    expect(idOf([b, a])).toEqual(ab);
    // 만기·보험료가 같아도 담보 금액·상태가 다르면 순번 없이 가르고, 순서를 바꿔도 같은 id
    const c1 = flat({ resCoverageLists: [cover({ resCoverageAmount: '1,000,000' })] });
    const c2 = flat({ resCoverageLists: [cover({ resCoverageAmount: '3,000,000' })] });
    const byAmount = (list: ReturnType<typeof flat>[]) =>
      new Map(run({ resFlatRateContractList: list }).policies.map((p) => [p.riders[0]!.amount, p.policyId]));
    const m12 = byAmount([c1, c2]);
    expect(new Set(m12.values()).size).toBe(2);
    expect([...m12.values()].some((id) => /\|\d+$/.test(id))).toBe(false);
    expect(byAmount([c2, c1])).toEqual(m12);
    // 담보 구분(정액 resAgreementType, 실손 resType)만 달라도 순서와 무관하게 가른다
    const idsOf = (r: ReturnType<typeof run>) => r.policies.map((p) => p.policyId);
    const g1 = flat({ resCoverageLists: [cover({ resAgreementType: '특약' })] });
    const g2 = flat({ resCoverageLists: [cover({ resAgreementType: '주계약' })] });
    const f12 = idsOf(run({ resFlatRateContractList: [g1, g2] }));
    expect(new Set(f12).size).toBe(2);
    expect(idsOf(run({ resFlatRateContractList: [g2, g1] }))).toEqual([f12[1], f12[0]]);
    const s1 = silson({ resPolicyNumber: '12****', resCoverageLists: [silsonCover({ resType: '급여' })] });
    const s2 = silson({ resPolicyNumber: '12****', resCoverageLists: [silsonCover({ resType: '상해급여' })] });
    const l12 = idsOf(run({ resActualLossContractList: [s1, s2] }));
    expect(new Set(l12).size).toBe(2);
    expect(l12.some((id) => /\|\d+$/.test(id))).toBe(false);
    expect(idsOf(run({ resActualLossContractList: [s2, s1] }))).toEqual([l12[1], l12[0]]);
    // 내용까지 모두 같으면 순번(어느 쪽이든 판정이 같다)
    const same = run({ resFlatRateContractList: [flat(), flat()] }).policies.map((p) => p.policyId);
    expect(new Set(same).size).toBe(2);
  });

  it('실손 담보마다 보장 기간을 넘기고, 질병 담보 시작 전 질병 진료는 계약 기간 밖으로 뺀다', () => {
    const { policies } = run({
      resActualLossContractList: [
        silson({
          resCoverageLists: [
            silsonCover({ resCoverageName: '상해입원의료비', commStartDate: '20200101', commEndDate: '종신' }),
            silsonCover({ commStartDate: '20250101', commEndDate: '종신' }),
          ],
        }),
      ],
    });
    expect(policies[0]!.riders.map((r) => [r.standardCode, r.startDate, r.endDate])).toEqual([
      ['SIL_01', '2020-01-01', null],
      ['SIL_03', '2025-01-01', null],
    ]);
    const v = (id: string, date: string): MedicalVisit => ({
      id,
      date,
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
    });
    const r = findUnclaimed({
      today: '2026-12-07',
      visits: [v('a', '2024-06-01'), v('b', '2025-06-01')],
      procedures: [],
      policies,
      payments: [],
      priorClaims: [],
      dismissedKeys: [],
    });
    const out = r.excluded.find((e) => e.eventDate === '2024-06-01');
    expect(out).toMatchObject({ reason: 'outside_contract' });
    expect(out!.detail).toContain('보장 기간');
    expect(r.excluded.find((e) => e.eventDate === '2025-06-01')?.reason).not.toBe('outside_contract');
  });

  it('실손 피보험자가 다르면 계약을 센다', () => {
    const { policies, skipped } = run({ resActualLossContractList: [silson({ resInsuredPerson: '김*수' })] });
    expect(policies).toEqual([]);
    expect(skipped.notInsured).toBe(1);
  });

  it('실손 지급 내역: 부지급은 빼고 날짜·금액을 바꾼다', () => {
    const detail = { resType: '입원', resReasonForPayment: '질병입원의료비', resPaymentDate: '20250320' };
    const { payments } = run({
      resActualLossPaymentList: [
        {
          resCompanyNm: '가나손해보험',
          resPolicyNumber: '98****',
          resInsuranceName: '테스트실손',
          resOccurDateTime: '20250310093000',
          resDetailList: [
            { ...detail, resPaidAmount: '1,200,000', resJudgeResult: '지급' },
            { ...detail, resPaidAmount: '0', resJudgeResult: '부지급' },
          ],
        },
      ],
    });
    expect(payments).toEqual([
      {
        insurerName: normalizeInsurerName('가나손해보험'),
        accidentDate: '2025-03-10',
        paidDate: '2025-03-20',
        amount: 1200000,
        description: '질병입원의료비',
      },
    ]);
  });

  it('일부지급·판정 누락 지급은 남기고 정확히 부지급만 뺀다', () => {
    const detail = { resType: '입원', resReasonForPayment: '질병입원의료비', resPaymentDate: '20250320', resPaidAmount: '0' };
    const { payments } = run({
      resActualLossPaymentList: [
        {
          resCompanyNm: '가나손해보험',
          resPolicyNumber: '98****',
          resInsuranceName: '테스트실손',
          resOccurDateTime: '20250310093000',
          resDetailList: [
            { ...detail, resJudgeResult: '일부지급' },
            { ...detail },
            { ...detail, resJudgeResult: ' 부지급 ' },
          ],
        },
      ],
    });
    expect(payments).toHaveLength(2);
  });

  it('지급 목록 키가 없으면 null, 빈 배열이면 빈 배열', () => {
    expect(run({}).payments).toBeNull();
    expect(run({ resActualLossPaymentList: [] }).payments).toEqual([]);
  });

  it('policyId 는 같은 입력이면 같고 회사|증권번호|시작일로 만든다', () => {
    const a = run({ resFlatRateContractList: [flat()] }).policies[0]!;
    const b = run({ resFlatRateContractList: [flat()] }).policies[0]!;
    expect(a.policyId).toBe(b.policyId);
    expect(a.policyId).toBe('credit4u:가나손해보험|12****|2023-03-01');
  });
});

describe('CODEF 응답 키가 빠지거나 data 가 비었을 때(리뷰 Focus 2)', () => {
  const matcher = createCoverageMatcher(SAMPLE_COVERAGE_MASTER);
  it('내보험다보여: data null·보장 목록 없음·문자열 칸 없음에도 던지지 않는다', () => {
    expect(fromCodefCredit4u(null as never, matcher, '홍길동')).toEqual({
      policies: [],
      payments: null,
      skipped: { notInsured: 0, unmatchedRiders: 0 },
    });
    const r = fromCodefCredit4u(
      {
        resFlatRateContractList: [
          { resCompanyNm: '가나손해보험', resPolicyNumber: '1', resInsuranceName: 'x', commStartDate: '20230301', commEndDate: '20991231', resContractStatus: '정상' } as never,
        ],
        resActualLossContractList: [
          { resCompanyNm: '가나손해보험', resPolicyNumber: '2', resInsuredPerson: '홍*동', resCoverageLists: [{ commStartDate: '20200101', commEndDate: '20991231' }] } as never,
        ],
      },
      matcher,
      '홍길동',
    );
    expect(r.policies).toHaveLength(1);
    expect(r.policies[0]!.riders[0]!.standardCode).toBe('SIL_03');
    expect(r.skipped.notInsured).toBe(0);
  });
  it('심평원: data null 이면 빈 결과', () => {
    expect(fromCodefHira(null as never, { from: '2023-12-08', to: '2026-12-08' }).visits).toEqual([]);
  });
});

describe('fromCodefHira 기관 등급(2026-12-08 사용자 결정: 추천 방식)', () => {
  // CODEF 응답에 기관 종별이 없어 이름으로 보수적으로 정한다. 의원은 의원, 그 밖은 공제가 가장 큰 상급종합 기준
  const row = (name: string, type = '외래') => ({
    resTreatStartDate: '20250310',
    resHospitalName: name,
    resTreatType: type,
    resVisitDays: '1',
    resTotalAmount: '50000',
    resPublicCharge: '30000',
    resDeductibleAmt: '20000',
  });
  it('의원 → clinic, 병원·종합병원·이름 모름 → tertiary', () => {
    const { visits } = fromCodefHira(
      { resBasicTreatList: [row('가나내과의원'), row('다라한의원'), row('마바병원'), row('사아대학교병원'), row('자차보건소')] },
      { from: '2023-12-08', to: '2026-12-08' },
    );
    expect(visits.map((v) => v.providerGrade)).toEqual(['clinic', 'clinic', 'tertiary', 'tertiary', 'tertiary']);
  });
});

describe('codefHiraHistory(고지의무 입력, spec §10)', () => {
  it('기본진료·세부진료·처방을 HiraHistory 로, 상병명 (양방) 접두·약국 코드도 PDF 와 같게', () => {
    const h = codefHiraHistory([
      {
        resBasicTreatList: [line({ resDiseaseName: '(양방)담석', resDepartment: '외과' }), line({ resDiseaseCode: '', resTreatType: '외래', resVisitDays: '' })],
        resDetailTreatList: [{ resTreatStartDate: '20250310', resHospitalName: '가나병원', resTreatType: '처치 및 수술', resCodeName: '복강경 담낭절제술' }],
        resPrescribeDrugList: [
          { resTreatStartDate: '20250312', resHospitalName: '다라약국', resTreatType: '처방조제', resDrugName: '졸피뎀정', resIngredients: '졸피뎀타르타르산염', resOneDose: '1', resDailyDosesNumber: '1', resTotalDosingdays: '30' },
        ],
      },
      null as never,
    ]);
    expect(h.basic[0]).toMatchObject({ seq: 1, date: '2025-03-10', provider: '가나병원', department: '외과', visitType: '입원', kcd: 'K80.2', diseaseName: '담석', medicine: '양방', days: 5, totalCost: 3000000 });
    expect(h.basic[1]).toMatchObject({ seq: 2, kcd: null, visitType: '외래', days: 1 });
    expect(h.detail[0]).toMatchObject({ date: '2025-03-10', category: '처치 및 수술', name: '복강경 담낭절제술' });
    expect(h.prescriptions[0]).toEqual({ seq: 1, date: '2025-03-12', provider: '다라약국', dispenseType: '처방조제', drugName: '졸피뎀정', ingredient: '졸피뎀타르타르산염', dose: '1', timesPerDay: '1', totalDays: 30 });
    expect(h.printedOn).toBeNull();
  });
  it('날짜를 못 읽는 줄은 빼고 경고에 남긴다', () => {
    const h = codefHiraHistory({ resBasicTreatList: [line({ resTreatStartDate: '' })] });
    expect(h.basic).toEqual([]);
    expect(h.warnings.length).toBe(1);
  });
});

describe('tidyPolicies(내보험다보여 계약 정리)', () => {
  const rider = (riderId: string, riderName: string, standardCode: string, amount = 100000) => ({
    riderId,
    riderName,
    standardCode,
    amount,
  });
  const policy = (riders: ReturnType<typeof rider>[]) => ({
    policyId: 'p1',
    insurerName: '가나생명',
    productName: '테스트건강',
    startDate: '2020-01-01',
    endDate: null,
    silsonGeneration: null,
    riders,
  });

  it('한 계약 안에서 이름·금액이 같은 특약은 처음 것만 남긴다(분류가 둘로 와도)', () => {
    const out = tidyPolicies([
      policy([rider('p1#1', '1-5종수술특약(3종)', 'SRG_09'), rider('p1#2', '1-5종수술특약(3종)', 'SRG_17'), rider('p1#3', '질병수술비', 'SRG_04')]),
    ]);
    expect(out[0]!.riders.map((r) => r.riderId)).toEqual(['p1#1', 'p1#3']);
  });

  it('수술 분류(SRG)인데 이름에 "술"이 없으면(CI·주계약·진단·치료비) 수술 특약으로 보지 않는다', () => {
    const out = tidyPolicies([
      policy([
        rider('p1#1', '주계약', 'SRG_04'),
        rider('p1#2', '두번보장CI특약(갱신형)', 'SRG_04'),
        rider('p1#3', '일반암진단', 'SRG_07'),
        rider('p1#4', '재해치료비특약', 'SRG_12'),
        rider('p1#5', '창상봉합술치료비', 'SRG_21'),
        rider('p1#6', '골절진단비', 'INJ_03'),
      ]),
    ]);
    expect(out[0]!.riders.map((r) => r.riderName)).toEqual(['창상봉합술치료비', '골절진단비']);
  });

  it('남는 특약이 없으면 계약을 뺀다', () => {
    expect(tidyPolicies([policy([rider('p1#1', '주계약', 'SRG_04')])])).toEqual([]);
  });

  it('계약 id 가 겹친 예전 제출본은 저장 순서로 가르고, 예전 공용 key 의 결정은 어느 쪽에도 붙지 않는다', () => {
    const out = tidyPolicies([
      policy([rider('p1#1', '질병수술비', 'SRG_04')]),
      policy([rider('p1#1', '질병수술비', 'SRG_04')]),
      { ...policy([rider('p2#1', '질병수술비', 'SRG_04')]), policyId: 'p2' },
    ]);
    expect(out.map((p) => [p.policyId, p.riders[0]!.riderId])).toEqual([
      ['p1|1', 'p1|1#1'],
      ['p1|2', 'p1|2#1'],
      ['p2', 'p2#1'],
    ]);
  });

  it('이름·금액이 같아도 담보 기간이 다르면(실손) 둘 다 남긴다', () => {
    const sil = (riderId: string, startDate: string) => ({ ...rider(riderId, '질병입원의료비', 'SIL_03'), startDate, endDate: null });
    const out = tidyPolicies([policy([sil('p1#1', '2020-01-01'), sil('p1#2', '2025-01-01'), sil('p1#3', '2025-01-01')])]);
    expect(out[0]!.riders.map((r) => r.riderId)).toEqual(['p1#1', 'p1#2']);
  });

  it('실손 담보가 둘 이상인데 담보별 기간이 없으면 예전 제출본으로 본다', () => {
    const sil = (endDate?: string | null) => ({
      ...rider('p1#1', '질병입원의료비', 'SIL_03'),
      ...(endDate !== undefined ? { startDate: '2020-01-01', endDate } : {}),
    });
    expect(lacksSilsonPeriods([policy([sil(), { ...sil(), riderId: 'p1#2', standardCode: 'SIL_01' }])])).toBe(true);
    expect(lacksSilsonPeriods([policy([sil(null), { ...sil(null), riderId: 'p1#2', standardCode: 'SIL_01' }])])).toBe(false);
    expect(lacksSilsonPeriods([policy([sil()])])).toBe(false);
  });
});
