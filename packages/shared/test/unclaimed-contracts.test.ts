// 내보험다보여 응답 → 가진 보험 계약·연령대 통계·보장분석 입력. 값은 모두 가짜.
import { describe, expect, it } from 'vitest';
import { SAMPLE_COVERAGE_MASTER } from '../src/coverage-analysis/master-sample.js';
import { contractsToCoveragePolicies, fromCodefContracts, type CodefCredit4uData } from '../src/unclaimed/index.js';

const ME = '김우천';
const cov = (o: Partial<Record<string, string>> = {}) => ({
  resInsuredPerson: '김*천',
  resCoverageName: '질병수술비',
  resCoverageAmount: '300000',
  resAgreementType: '수술',
  resCoverageStatus: '정상',
  ...o,
});
const flat = (o: Record<string, unknown> = {}) => ({
  resCompanyNm: '가나생명',
  resPolicyNumber: '2023****',
  resInsuranceName: '(무)가나건강보험',
  resContractStatus: '정상',
  commStartDate: '20230412',
  commEndDate: '20680412',
  resContractor: '김*천',
  resPremium: '52300',
  resPaymentCycle: '월납',
  resPaymentPeriod: '20년',
  resCoverageLists: [cov()],
  ...o,
});
const one = (o: Record<string, unknown> = {}) =>
  fromCodefContracts({ resFlatRateContractList: [flat(o)] } as CodefCredit4uData, ME).contracts[0]!;

describe('fromCodefContracts', () => {
  it('종료일: 종신은 lifetime, 빈 값은 모름(둘 다 endDate null)', () => {
    expect(one({ commEndDate: '종신' })).toMatchObject({ endDate: null, lifetime: true });
    expect(one({ commEndDate: '' })).toMatchObject({ endDate: null, lifetime: false });
    expect(one()).toMatchObject({ endDate: '2068-04-12', lifetime: false });
  });

  it('정액 계약의 보험료·주기·기간·계약자를 담는다', () => {
    expect(one()).toMatchObject({
      kind: 'flat',
      insurerName: '가나생명',
      productName: '(무)가나건강보험',
      contractor: '김*천',
      startDate: '2023-04-12',
      endDate: '2068-04-12',
      premium: 52300,
      monthlyPremium: 52300,
      paymentCycle: '월납',
      paymentPeriod: '20년',
      active: true,
      insuredIsSelf: true,
    });
    expect(one().riders).toEqual([
      { name: '질병수술비', amount: 300000, type: '수술', status: '정상', insured: '김*천', isSelf: true },
    ]);
  });

  it('연납은 12로 나눠 월 보험료로 본다', () => {
    expect(one({ resPremium: '1,200,000', resPaymentCycle: '연납' }).monthlyPremium).toBe(100000);
    expect(one({ resPremium: '500000', resPaymentCycle: '일시납' }).monthlyPremium).toBe(0);
  });

  it('납입주기가 없으면 월 보험료를 모른다(null), N개월납은 N으로 나눈다', () => {
    expect(one({ resPaymentCycle: undefined }).monthlyPremium).toBeNull();
    expect(one({ resPremium: '150000', resPaymentCycle: '3개월납' }).monthlyPremium).toBe(50000);
    expect(one({ resPremium: '600000', resPaymentCycle: '6월납' }).monthlyPremium).toBe(100000);
  });

  it('납입완료·납입면제 계약은 살아 있는 계약이다', () => {
    expect(one({ resContractStatus: '납입완료' }).active).toBe(true);
    expect(one({ resContractStatus: '납입면제' }).active).toBe(true);
    expect(one({ resContractStatus: '실효' }).active).toBe(false);
  });

  it('보험료 칸이 없거나 숫자가 아니면 null', () => {
    expect(one({ resPremium: undefined })).toMatchObject({ premium: null, monthlyPremium: null });
    expect(one({ resPremium: '-' })).toMatchObject({ premium: null, monthlyPremium: null });
  });

  it('실손 계약은 보험료가 null 이고 기간은 가장 이른 시작~가장 늦은 종료', () => {
    const { contracts } = fromCodefContracts(
      {
        resActualLossContractList: [
          {
            resCompanyNm: '다라손해보험',
            resPolicyNumber: '2016****',
            resInsuranceName: '(무)다라실손',
            resContractStatus: '정상',
            resInsuredPerson: '김*천',
            resCoverageLists: [
              { commStartDate: '20160530', commEndDate: '20310530', resType: '실손의료비', resCoverageName: '상해의료', resCoverageAmount: '500000', resCoverageStatus: '정상' },
              { commStartDate: '20150101', commEndDate: '20350101', resType: '실손의료비', resCoverageName: '질병의료', resCoverageAmount: '500000', resCoverageStatus: '정상' },
            ],
          },
        ],
      },
      ME,
    );
    expect(contracts[0]).toMatchObject({
      kind: 'silson',
      premium: null,
      monthlyPremium: null,
      startDate: '2015-01-01',
      endDate: '2035-01-01',
      insuredIsSelf: true,
    });
  });

  it('상태: 정상·계약부활은 active, 해지·만기·소멸·청약철회는 아님', () => {
    expect(one({ resContractStatus: '계약부활' }).active).toBe(true);
    for (const s of ['해지', '만기', '소멸', '청약철회']) expect(one({ resContractStatus: s }).active).toBe(false);
  });

  it('종신 종료일은 null, 상품명에 갱신이 있으면 renewal', () => {
    expect(one({ commEndDate: '종신' }).endDate).toBeNull();
    expect(one().renewal).toBe(false);
    expect(one({ resInsuranceName: '(무)갱신형 가나보험' }).renewal).toBe(true);
  });

  it('피보험자가 다른 계약은 insuredIsSelf false', () => {
    const c = one({ resCoverageLists: [cov({ resInsuredPerson: '홍*동' })] });
    expect(c.insuredIsSelf).toBe(false);
    expect(c.riders[0]!.isSelf).toBe(false);
  });

  it('연령대 통계를 그대로 담는다', () => {
    const r = fromCodefContracts(
      {
        resFlatRateStatisticsList: [
          { resCoverageName: '골절진단', resSelfCoverageAmt: '300', resAvgGroupCoverageAmt: '380', resCoverageCode: 'A4301' },
        ],
      },
      ME,
    );
    expect(r.statistics).toEqual([{ name: '골절진단', selfAmount: '300', groupAverage: '380', code: 'A4301' }]);
    expect(fromCodefContracts(null, ME)).toEqual({ contracts: [], statistics: [], cars: [] });
  });
});

describe('contractsToCoveragePolicies', () => {
  it('해지·남의 계약을 빼고 본인 특약만 합산한다', () => {
    const { contracts } = fromCodefContracts(
      {
        resFlatRateContractList: [
          flat({
            resCoverageLists: [cov(), cov({ resInsuredPerson: '홍*동', resCoverageName: '암진단비', resCoverageAmount: '30000000', resAgreementType: '진단' })],
          }),
          flat({ resContractStatus: '해지', resInsuranceName: '(무)해지보험' }),
          flat({ resInsuranceName: '(무)자녀보험', resCoverageLists: [cov({ resInsuredPerson: '홍*동' })] }),
        ],
      } as CodefCredit4uData,
      ME,
    );
    const policies = contractsToCoveragePolicies(contracts, {
      customerId: 'c1',
      master: SAMPLE_COVERAGE_MASTER,
      today: new Date('2026-12-09'),
    });
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({
      productName: '(무)가나건강보험',
      status: '유지',
      monthlyPremium: 52300,
      paymentYears: 20,
      startDate: '2023-04-12',
      endDate: '2068-04-12',
    });
    expect(policies[0]!.riders.map((r) => r.originalRawName)).toEqual(['질병수술비']);
  });

  it('살아 있는 계약 안의 만기·소멸 특약은 합산하지 않는다', () => {
    const { contracts } = fromCodefContracts(
      {
        resFlatRateContractList: [
          flat({
            resCoverageLists: [
              cov(),
              cov({ resCoverageName: '암진단비', resCoverageAmount: '30000000', resAgreementType: '진단', resCoverageStatus: '만기' }),
            ],
          }),
        ],
      } as CodefCredit4uData,
      ME,
    );
    const policies = contractsToCoveragePolicies(contracts, { customerId: 'c1', master: SAMPLE_COVERAGE_MASTER, today: new Date('2026-12-09') });
    expect(policies[0]!.riders.map((r) => r.originalRawName)).toEqual(['질병수술비']);
  });
});

describe('fromCodefContracts — 자동차보험', () => {
  const car = (o: Record<string, unknown> = {}) => ({
    resCompanyNm: '다라손해보험',
    resPolicyNumber: '2026****',
    resInsuranceName: '개인용자동차보험',
    resContractStatus: '정상',
    commStartDate: '20260301',
    commEndDate: '20270301',
    commCarName: '가나세단',
    resCarNo: '12가****',
    resPremium: '853,000',
    resPaymentCycle: '일시납',
    resPaymentPeriod: '일시납',
    resContractor: '김*천',
    resCoverageLists: [
      { resCoverageName: '대인배상Ⅱ', resCoverageAmount: '무한', resCoverageStatus: '정상', resInsuredPerson: '김*천' },
    ],
    ...o,
  });
  const cars = (list: unknown) => fromCodefContracts({ resCarContractList: list } as CodefCredit4uData, ME).cars;

  it('자동차보험 계약을 차명·차량번호·보험료·기간·담보와 함께 담는다(담보 금액은 원문 그대로)', () => {
    expect(cars([car()])).toEqual([
      {
        insurerName: '다라손해',
        productName: '개인용자동차보험',
        policyNumber: '2026****',
        carName: '가나세단',
        carNo: '12가****',
        contractor: '김*천',
        status: '정상',
        active: true,
        startDate: '2026-03-01',
        endDate: '2027-03-01',
        premium: 853000,
        paymentCycle: '일시납',
        coverages: [{ name: '대인배상Ⅱ', amount: '무한', status: '정상' }],
      },
    ]);
  });

  it('목록이 없으면 빈 목록, 차량번호·차명이 빠지면 null, 해지는 active=false', () => {
    expect(cars(undefined)).toEqual([]);
    const c = cars([car({ resCarNo: undefined, commCarName: '', resContractStatus: '해지', resCoverageLists: undefined })])[0]!;
    expect(c).toMatchObject({ carNo: null, carName: null, active: false, coverages: [] });
  });
});
