import { describe, expect, it } from 'vitest';
import {
  compareCars,
  FAILED,
  NOT_RENEWABLE,
  UNREADABLE,
} from '../../../src/features/unclaimed/model/carCompare';
import { carInput } from '../../../src/features/unclaimed/model/codefInputs';
import type { CodefResult } from '../../../src/features/unclaimed/model/customerFlow';

// 보험다모아 갱신 보험료 비교(2026-12-14). 값은 모두 가짜다
const ok = (data: unknown): CodefResult => ({ code: 'CF-00000', message: '성공', extraMessage: '', data });
const person = { userName: '홍길동', phoneNo: '01012345678', loginType: '4' };
const cars = [
  {
    resCompanyNm: '삼성화재',
    resOrganizationCode: '0108',
    resCarNo: '6*거2**9',
    resCalcAbleYN: '1',
    resAccountEndDate: '20270105',
    resVehicleIdNo: 'VIN-A',
    commDetailParam: 'S1',
    resCarInfoList: [{ commCarName: 'K5' }],
  },
  { resCompanyNm: 'DB손해보험', resCarNo: '1**구****', resCalcAbleYN: '0', resAccountEndDate: '20270801' },
];
const coverage = {
  resCarNo: '6*거2**9',
  reqBasicAgreement1: '가입',
  reqBasicAgreement2: '5억원',
  reqBasicAgreement3: '자기신체손해',
  reqBasicAgreement6: '가입',
  reqBasicAgreement7: '200만원',
  reqDriverRange: '누구나',
  commDetailParam: 'S2',
};

describe('compareCars', () => {
  it('만기 30일 안 차량만 담보 → 같은 담보로 보험료계산, 세션 키·차대번호는 뒤 조회에만 쓰고 결과에 남기지 않는다', async () => {
    const asked: { api: string; input: Record<string, unknown> }[] = [];
    const out = await compareCars(
      cars,
      person,
      async (api, input) => {
        asked.push({ api, input });
        return api === 'carInfo'
          ? ok(coverage)
          : ok([
              { resCompanyNm: '현대해상', resTotalPremium: '812,000' },
              { resCompanyNm: 'KB손해보험', resTotalPremium: '790000' },
            ]);
      },
      '2026-12-14',
    );
    expect(asked.map((a) => a.api)).toEqual(['carInfo', 'carFee']);
    expect(asked[0]!.input).toEqual({ ...person, detailParam: 'S1' });
    expect(asked[1]!.input).toMatchObject({
      ...person,
      detailParam: 'S2',
      carNo: 'VIN-A',
      startDate: '20270105',
      baseCarType: '0',
      basicAgreement2: '7',
      basicAgreement3: '1',
      driverRange: '3',
    });
    expect(out[0]!.quotes!.map((q) => q.insurerName)).toEqual(['KB손해보험', '현대해상']);
    expect(out[0]!.coverage?.property).toBe('5억원');
    expect(out[0]).not.toHaveProperty('detailParam');
    expect(out[0]).not.toHaveProperty('vehicleId');
    expect(out[1]).toMatchObject({ calcAble: false, quotes: null, note: NOT_RENEWABLE });
  });

  it('계산할 차량이 없으면 더 부르지 않는다', async () => {
    let n = 0;
    const out = await compareCars([cars[1]], person, async () => (n++, ok({})), '2026-12-14');
    expect(n).toBe(0);
    expect(out).toHaveLength(1);
  });

  it('담보를 읽지 못하면 계산하지 않고, 연결 실패는 사유만 남기고 이어 간다', async () => {
    const unreadable = await compareCars(
      [cars[0]],
      person,
      async () => ok({ ...coverage, reqDriverRange: '임직원한정' }),
      '2026-12-14',
    );
    expect(unreadable[0]).toMatchObject({ quotes: null, note: UNREADABLE });

    const broken = await compareCars(
      [cars[0]],
      person,
      async (api) => {
        if (api === 'carFee') throw new Error('network');
        return ok(coverage);
      },
      '2026-12-14',
    );
    expect(broken[0]).toMatchObject({ quotes: null, note: FAILED });
    expect(broken[0]!.coverage).not.toBeNull();
  });
});

describe('carInput', () => {
  const p = { name: '홍길동', rrn: '9001011234567', phone: '01012345678', telecom: '4', authApp: 'sms' };
  const enc = async (s: string) => `ENC(${s})`;

  it('문자 인증은 뒤 7자리를 암호화하고 통신사는 그대로(알뜰폰 포함)', async () => {
    expect(await carInput(p, enc)).toEqual({
      userName: '홍길동',
      phoneNo: '01012345678',
      loginType: '4',
      telecom: '4',
      birthDate: '900101',
      identity: 'ENC(1234567)',
      identityEncYn: 'Y',
    });
  });

  it('간편인증은 앱 번호와 같은 망 통신사, 토스는 보험다모아에 없어 문자로', async () => {
    expect(await carInput({ ...p, authApp: '1' }, enc)).toMatchObject({
      loginType: '6',
      loginTypeLevel: '1',
      telecom: '1',
      identity: '9001011234567',
    });
    expect(await carInput({ ...p, authApp: '8' }, enc)).toMatchObject({ loginType: '4' });
  });
});
