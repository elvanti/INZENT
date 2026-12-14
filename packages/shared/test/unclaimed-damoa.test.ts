import { describe, expect, it } from 'vitest';
import {

  damoaFeeOptions,
  damoaStartDate,
  fromDamoaCarInfo,
  fromDamoaCars,
  fromDamoaFee,
  type DamoaCoverage,
} from '../src/index.js';
import { damoaDriverRange } from '../src/unclaimed/adapters/codef-damoa.js';

// 값은 CODEF 개발가이드 예시 모양을 본뜬 가짜 값이다
describe('보험다모아 소유자동차 정보', () => {
  it('단건 객체를 차량 하나로 읽는다', () => {
    const cars = fromDamoaCars({
      resCompanyNm: '삼성화재해상보험',
      resCarNo: '6*거2**9',
      commDetailParam: 'abc=',
      resCalcAbleYN: '1',
      resOrganizationCode: '0108',
      resAccountEndDate: '20270105',
      resCarInfoList: [{ commCarName: 'K5' }],
    });
    expect(cars).toEqual([
      {
        insurerName: '삼성화재해상보험',
        insurerCode: '0108',
        carNo: '6*거2**9',
        carName: 'K5',
        endDate: '2027-01-05',
        calcAble: true,
        coverage: null,
        quotes: null,
        note: null,
        detailParam: 'abc=',
        vehicleId: '',
      },
    ]);
  });

  it('소유 차량이 없을 때 오는 빈 항목은 버리고, 계산가능여부가 1이 아니면 계산 불가', () => {
    expect(fromDamoaCars({ resCarNo: '', resCompanyNm: '' })).toEqual([]);
    const cars = fromDamoaCars([
      { resCarNo: '1**구****', resCompanyNm: 'DB손해보험', resCalcAbleYN: '' },
      { resCarNo: '', resCompanyNm: '' },
    ]);
    expect(cars).toHaveLength(1);
    expect(cars[0]!.calcAble).toBe(false);
    expect(cars[0]!.endDate).toBeNull();
  });
});

describe('보험다모아 자동차보험정보', () => {
  it('기존 담보를 읽는다', () => {
    const [r] = fromDamoaCarInfo({
      resCarNo: '1**구****',
      reqBasicAgreement1: '가입',
      reqBasicAgreement2: '5억원',
      reqBasicAgreement3: '자동차상해',
      reqBasicAgreement6: '가입',
      reqBasicAgreement7: '200만원',
      reqDriverRange: '부부한정',
      reqYoungestBirth: '19900101',
      commDetailParam: 'k~',
    });
    expect(r!.carNo).toBe('1**구****');
    expect(r!.coverage?.property).toBe('5억원');
    expect(r!.coverage?.youngestBirth).toBe('1990-01-01');
    expect(r!.detailParam).toBe('k~');
  });

  it('만기 30일 밖이면 담보 없이 사유만', () => {
    const r = fromDamoaCarInfo([
      { resCarNo: '1**구****', resResultDesc: '자동차보험 만기일 30일내인 차량만 조회가 가능합니다.' },
      { resCarNo: '2**나****', reqBasicAgreement2: '3억원' },
    ]);
    expect(r[0]!.coverage).toBeNull();
    expect(r[0]!.note).toContain('30일');
    expect(r[1]!.coverage?.property).toBe('3억원');
  });
});

describe('보험다모아 보험료계산', () => {
  it('보험사별 보험료를 낮은 순으로, 못 낸 곳은 뒤로', () => {
    const q = fromDamoaFee([
      { resCompanyNm: '현대해상', resOrganizationCode: '0109', resTotalPremium: '812,340' },
      { resCompanyNm: '삼성화재', resOrganizationCode: '0108', resTotalPremium: '', resResultDesc: '계산 불가' },
      { resCompanyNm: 'DB손해보험', resOrganizationCode: '0111', resTotalPremium: '765000', resMileageAfterAmt: '700000' },
    ]);
    expect(q.map((x) => x.insurerName)).toEqual(['DB손해보험', '현대해상', '삼성화재']);
    expect(q[0]!.mileageAfter).toBe(700000);
    expect(q[2]!.note).toBe('계산 불가');
  });
});

describe('기존 담보 → 보험료계산 입력', () => {
  const base: DamoaCoverage = {
    bodily2: '가입',
    property: '5억원',
    selfInjury: '자동차상해',
    uninsured: '가입(2억원)',
    roadside: '가입',
    ownCar: '가입',
    surchargeBase: '200만원',
    driverRange: '부부한정',
    youngestBirth: '1990-01-01',
  };

  it('같은 조건의 코드로 바꾼다', () => {
    expect(damoaFeeOptions(base)).toMatchObject({
      baseCarType: '0',
      basicAgreement1: '1',
      basicAgreement2: '7',
      basicAgreement3: '2',
      basicAgreement4: '1',
      basicAgreement5: '1',
      basicAgreement6: '1',
      basicAgreement7: '4',
      driverRange: '4',
      youngestBirth: '19900101',
      specialDc1: '0',
      blackBoxDc: '0',
    });
  });

  it('무보험차상해는 대인II·자기신체가 없으면 고르지 않는다', () => {
    expect(damoaFeeOptions({ ...base, selfInjury: '미가입' })).toMatchObject({
      basicAgreement3: '0',
      basicAgreement4: '0',
    });
  });

  it('피보험자 1인이면 최연소 생년월일을 보내지 않는다', () => {
    expect(damoaFeeOptions({ ...base, driverRange: '피보험자1인' })).not.toHaveProperty('youngestBirth');
  });

  it('대물·운전자범위를 읽지 못하면 계산하지 않는다(null)', () => {
    expect(damoaFeeOptions({ ...base, property: '7억원' })).toBeNull();
    expect(damoaFeeOptions({ ...base, property: '' })).toBeNull();
    expect(damoaFeeOptions({ ...base, driverRange: '임직원' })).toBeNull();
  });

  it('운전자범위 글', () => {
    expect(damoaDriverRange('누구나')).toBe('3');
    expect(damoaDriverRange('가족한정(형제자매 포함)')).toBe('6');
    expect(damoaDriverRange('가족한정')).toBe('5');
    expect(damoaDriverRange('피보험자1인+지정1인')).toBe('2');
    expect(damoaDriverRange('피보험자 1인')).toBe('1');
  });

  it('갱신 시작일은 만기일, 지났거나 모르면 오늘', () => {
    expect(damoaStartDate('2027-01-05', '2026-12-14')).toBe('20270105');
    expect(damoaStartDate('2026-12-01', '2026-12-14')).toBe('20261214');
    expect(damoaStartDate(null, '2026-12-14')).toBe('20261214');
  });
});
