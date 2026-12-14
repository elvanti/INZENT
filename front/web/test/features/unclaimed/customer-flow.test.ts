import { describe, expect, it } from 'vitest';
import {
  afterCodef,
  checkCredit4uId,
  checkCredit4uNewAccount,
  buildSubmission,
  checkCredit4uPassword,
  carsOf, contractsOf,
  hiraHistoryOf,
  medicalOf,
  lookbackRange,
  twoWayExtra,
  type Step,
} from '../../../src/features/unclaimed/model/customerFlow';
import { codefMessage } from '../../../src/features/unclaimed/model/codefMessages';
import { medicalInput } from '../../../src/features/unclaimed/model/codefInputs';

// 고객 링크 단계 상태 기계(spec §5 고객 화면, §6 오류): CODEF 응답의 code·continue2Way·extraInfo로 다음 단계를 고른다
const tw = { jobIndex: 0, threadIndex: 0, jti: 'jti-1', twoWayTimestamp: 1733600000000 };
const need2 = (extraInfo: Record<string, unknown>, method?: string) => ({
  code: 'CF-03002',
  message: '추가 인증 필요',
  extraMessage: '',
  data: { continue2Way: true, method, ...tw, extraInfo },
});
const ok = (data: unknown) => ({ code: 'CF-00000', message: '성공', extraMessage: '', data });
const medical: Step = { kind: 'medical' };
const login: Step = { kind: 'insurance', mode: 'login', needIdentity: false };

describe('afterCodef', () => {
  it('심평원 휴대폰 문자 인증: 보안문자(자동인식 실패 시) → SMS 인증번호 → 성공이면 보험 계약 단계로', () => {
    const a = afterCodef('medical', medical, need2({ reqSecureNo: 'iVBORw0KGgo=' }));
    expect(a.step).toEqual({ kind: 'secure', api: 'medical', twoWay: tw, image: 'iVBORw0KGgo=', needIdentity: false });
    const b = afterCodef('medical', a.step, need2({ reqSMSAuthNo: '' }));
    expect(b.step).toEqual({ kind: 'sms', api: 'medical', twoWay: tw, needIdentity: false });
    expect(twoWayExtra(b.step, '654321')).toEqual({ smsAuthNo: '654321', is2Way: true, twoWayInfo: tw });
    const c = afterCodef('medical', b.step, ok({ resList: [] }));
    expect(c.step).toEqual(login);
    expect(c.done?.api).toBe('medical');
  });

  it('심평원 SMS 인증번호가 틀리면(오류 코드) 진료 내역 입력으로 돌아간다', () => {
    const t = afterCodef('medical', { kind: 'sms', api: 'medical', twoWay: tw, needIdentity: false }, {
      code: 'CF-12100', message: '인증번호 오류', extraMessage: '', data: {},
    });
    expect(t.step).toEqual(medical);
  });

  it('심평원 1차 CF-03002 + commSimpleAuth → 승인 대기, [승인했어요]의 2way 는 simpleAuth + twoWayInfo', () => {
    const t = afterCodef('medical', medical, need2({ commSimpleAuth: 'true' }));
    expect(t.step).toEqual({ kind: 'medicalWait', twoWay: tw });
    expect(twoWayExtra(t.step)).toEqual({ simpleAuth: '1', is2Way: true, twoWayInfo: tw });
  });

  it('내보험다보여 1차 reqSecureNo → 보안문자(이미지), 다음 reqSMSAuthNo → SMS', () => {
    const a = afterCodef('insurance', login, need2({ reqSecureNo: 'iVBORw0KGgo=' }));
    expect(a.step).toEqual({ kind: 'secure', api: 'insurance', twoWay: tw, image: 'iVBORw0KGgo=', needIdentity: false });
    expect(twoWayExtra(a.step, '123456')).toEqual({ secureNo: '123456', secureNoRefresh: '0', is2Way: true, twoWayInfo: tw });
    const b = afterCodef('insurance', a.step, need2({ reqSMSAuthNo: '' }));
    expect(b.step).toEqual({ kind: 'sms', api: 'insurance', twoWay: tw, needIdentity: false });
    expect(twoWayExtra(b.step, '654321')).toEqual({ smsAuthNo: '654321', is2Way: true, twoWayInfo: tw });
  });

  it('첫 응답이 CF-00000 이면 추가 인증 없이 다음으로(심평원 → 계약 → 자동차보험 → 보내기)', () => {
    const m = afterCodef('medical', medical, ok({ resBasicTreatList: [] }));
    expect(m.step).toEqual(login);
    expect(m.done).toEqual({ api: 'medical', data: { resBasicTreatList: [] } });
    const i = afterCodef('insurance', login, ok({ resFlatRateContractList: [] }));
    expect(i.step).toEqual({ kind: 'car' });
    expect(i.done?.api).toBe('insurance');
    const c = afterCodef('car', { kind: 'car' }, ok({ resCarNo: '1**구****' }));
    expect(c.step).toEqual({ kind: 'ready' });
    expect(c.done).toEqual({ api: 'car', data: { resCarNo: '1**구****' } });
  });

  it('보험다모아 소유자동차: SMS → 인증번호, 간편인증 → 승인 대기, 오류면 자동차보험 단계로 돌아간다', () => {
    const car: Step = { kind: 'car' };
    const sms = afterCodef('car', car, need2({ reqSMSAuthNo: '' }));
    expect(sms.step).toEqual({ kind: 'sms', api: 'car', twoWay: tw, needIdentity: false });
    expect(twoWayExtra(sms.step, '123456')).toEqual({ smsAuthNo: '123456', is2Way: true, twoWayInfo: tw });
    const simple = afterCodef('car', car, need2({ commSimpleAuth: 'true' }));
    expect(simple.step).toEqual({ kind: 'pass', api: 'car', twoWay: tw, needIdentity: false });
    const bad = afterCodef('car', sms.step, { code: 'CF-13300', message: '', extraMessage: '', data: {} });
    expect(bad.step).toEqual(car);
    expect(bad.notice).toBeTruthy();
  });

  it('가입 성공(resRegistrationStatus 1)은 로그인 단계로, 화면이 같은 아이디로 바로 조회한다', () => {
    const r = afterCodef('register', { kind: 'insurance', mode: 'register', needIdentity: false }, ok({ resRegistrationStatus: '1' }));
    expect(r.step).toEqual(login);
    expect(r.registered).toBe(true);
    expect(r.notice).toContain('가입');
    expect(r.done).toBeUndefined();
  });

  it('CF-12827 은 보안문자·SMS 중이었어도 로그인 단계로 돌아가 안내 문구를 띄운다', () => {
    const r = afterCodef('insurance', { kind: 'sms', api: 'insurance', twoWay: tw, needIdentity: false }, {
      code: 'CF-12827',
      message: '아이디 오류',
      extraMessage: '',
      data: {},
    });
    expect(r.step).toEqual(login);
    expect(r.notice).toBe(codefMessage('CF-12827', ''));
  });

  it('CF-12831(본인인증 필요)은 로그인 단계에서 본인인증 정보를 함께 보내게 한다', () => {
    const r = afterCodef('insurance', login, { code: 'CF-12831', message: '', extraMessage: '', data: {} });
    expect(r.step).toEqual({ kind: 'insurance', mode: 'login', needIdentity: true });
  });

  it('본인인증 필요(CF-12831) 뒤 보안문자를 틀려도 본인인증 정보를 계속 보낸다(호출 한도를 헛되이 쓰지 않게)', () => {
    const withId: Step = { kind: 'insurance', mode: 'login', needIdentity: true };
    const secure = afterCodef('insurance', withId, need2({ reqSecureNo: 'img' })).step;
    const wrong = afterCodef('insurance', secure, { code: 'CF-12837', message: '', extraMessage: '', data: {} });
    expect(wrong.step).toEqual(withId);
    const sms = afterCodef('insurance', secure, need2({ reqSMSAuthNo: '' })).step;
    expect(afterCodef('insurance', sms, { code: 'CF-99999', message: '', extraMessage: '', data: {} }).step).toEqual(
      withId,
    );
  });

  it('심평원 오류(시간 초과 등)는 진료 내역 입력으로 돌아간다', () => {
    const r = afterCodef('medical', { kind: 'medicalWait', twoWay: tw }, {
      code: 'CF-99999',
      message: '인증 대기 시간이 초과되었습니다',
      extraMessage: '',
      data: {},
    });
    expect(r.step).toEqual(medical);
    expect(r.notice).toContain('시간');
  });

  it('추가 인증 종류를 알 수 없으면 그 단계 입력으로 돌아가 다시 시도하게 한다', () => {
    const r = afterCodef('insurance', login, need2({ somethingElse: 'x' }));
    expect(r.step).toEqual(login);
    expect(r.notice).toBeTruthy();
  });
});

describe('입력 규칙·기간', () => {
  it('아이디 6~12자, 비밀번호 9~20자 영문·숫자·특수문자', () => {
    expect(checkCredit4uId('abc12')).toBeTruthy();
    expect(checkCredit4uId('abc123')).toBeNull();
    expect(checkCredit4uPassword('abcd1234')).toBeTruthy();
    expect(checkCredit4uPassword('abcd12345')).toBeTruthy();
    expect(checkCredit4uPassword('abcd1234!')).toBeNull();
  });
  it('조회 기간은 오늘부터 3년 전까지(YYYY-MM-DD)', () => {
    expect(lookbackRange(new Date('2026-12-08T10:00:00+09:00'))).toEqual({ from: '2023-12-08', to: '2026-12-08' });
  });
});

describe('codefMessage', () => {
  it('CF-12100(기관 오류 메시지)은 기관이 보낸 문구를 보여 주되 긴 숫자는 가린다', () => {
    const m = codefMessage('CF-12100', '해당 기관 오류', '인증번호가 일치하지 않습니다. 01012345678');
    expect(m).toContain('인증번호가 일치하지 않습니다');
    expect(m).not.toMatch(/\d{4,}/);
    expect(codefMessage('CF-12100', '', '')).toContain('(CF-12100)');
  });
  it('모르는 코드는 잠시 뒤 다시 시도 안내', () => {
    expect(codefMessage('CF-77777', '')).toContain('잠시 뒤 다시 시도해 주세요');
    // 원인을 찾을 수 있게 코드는 붙인다(코드는 개인정보가 아니다)
    expect(codefMessage('CF-77777', '')).toContain('(CF-77777)');
  });
  it('모르는 코드라도 CODEF 문구가 있으면 긴 숫자를 가려 코드와 함께 보여 준다', () => {
    const m = codefMessage('CF-19999', '요청 처리 실패', 'SMS 인증번호가 만료되었습니다 01012345678');
    expect(m).toContain('SMS 인증번호가 만료되었습니다');
    expect(m).toContain('(CF-19999)');
    expect(m).not.toContain('01012345678');
  });
});

describe('제출본 v3 읽기(spec §10)', () => {
  const matcher = { match: () => null } as never;
  const hira = {
    resBasicTreatList: [
      { resTreatStartDate: '20250310', resHospitalName: '가나의원', resTreatType: '외래', resDiseaseCode: 'I10', resVisitDays: '1', resTotalAmount: '30000', resPublicCharge: '20000', resDeductibleAmt: '10000' },
    ],
    resPrescribeDrugList: [{ resTreatStartDate: '20250310', resHospitalName: '가나약국', resDrugName: '혈압약', resTotalDosingdays: '30' }],
  };
  const credit4u = {
    resFlatRateContractList: [
      { resCompanyNm: '가나생명', resPolicyNumber: '2023****', resInsuranceName: '(무)가나건강', resContractStatus: '정상', commStartDate: '20230412', commEndDate: '20680412', resPremium: '52300', resPaymentCycle: '월납', resPaymentPeriod: '20년', resCoverageLists: [{ resInsuredPerson: '홍*동', resCoverageName: '질병수술비', resCoverageAmount: '300000', resAgreementType: '수술', resCoverageStatus: '정상' }] },
    ],
    resFlatRateStatisticsList: [{ resCoverageName: '골절진단', resSelfCoverageAmt: '300', resAvgGroupCoverageAmt: '380' }],
    resCarContractList: [
      { resCompanyNm: '다라손해보험', resPolicyNumber: '2026****', resInsuranceName: '개인용자동차보험', resContractStatus: '정상', commStartDate: '20260301', commEndDate: '20270301', commCarName: '가나세단', resCarNo: '12가****', resPremium: '853000', resPaymentCycle: '일시납', resCoverageLists: [{ resCoverageName: '대인배상Ⅱ', resCoverageAmount: '무한', resCoverageStatus: '정상' }] },
    ],
  };
  const sub = buildSubmission(hira, credit4u, { insuredName: '홍길동', range: { from: '2021-12-08', to: '2026-12-08' }, matcher, now: new Date('2026-12-08T00:00:00Z') });
  it('미청구 입력과 고지의무 입력을 같은 조회에서 만든다', () => {
    expect(medicalOf(sub).visits[0]).toMatchObject({ date: '2025-03-10', providerGrade: 'clinic', coveredSelfPay: 10000 });
    expect(hiraHistoryOf(sub)!.prescriptions[0]).toMatchObject({ drugName: '혈압약', totalDays: 30 });
  });
  it('buildSubmission 은 v3 로 계약·통계를 담는다', () => {
    expect(sub.version).toBe(3);
    expect(contractsOf(sub)).toHaveLength(1);
    expect(contractsOf(sub)![0]).toMatchObject({ productName: '(무)가나건강', monthlyPremium: 52300, insuredIsSelf: true });
    expect(sub.insurance.statistics[0]!.name).toBe('골절진단');
  });
  it('같은 내보험다보여 응답의 자동차보험 계약도 담고, 담기 전 제출본은 carsOf 가 null', () => {
    expect(carsOf(sub)).toEqual([expect.objectContaining({ carName: '가나세단', carNo: '12가****', premium: 853000 })]);
    const before = { ...sub.insurance };
    delete before.cars;
    expect(carsOf({ ...sub, insurance: before })).toBeNull();
  });
  it('contractsOf 는 v2 에 null, v2 도 고지의무 이력을 낸다', () => {
    const { policies, payments, skipped } = sub.insurance;
    const v2 = { ...sub, version: 2 as const, insurance: { policies, payments, skipped } };
    expect(contractsOf(v2)).toBeNull();
    expect(hiraHistoryOf(v2)!.prescriptions).toHaveLength(1);
    expect(medicalOf(v2).visits).toHaveLength(1);
  });
  it('옛 v1 제출본은 미청구만, 고지의무는 null', () => {
    const v1 = { version: 1 as const, fetchedAt: '', medical: { visits: [], procedures: [], dataRange: { from: '', to: '' } }, insurance: sub.insurance };
    expect(medicalOf(v1).visits).toEqual([]);
    expect(hiraHistoryOf(v1)).toBeNull();
  });
});

describe('medicalInput(심평원 1차 입력)', () => {
  const p = { name: '홍길동', rrn: '9001011234567', phone: '01000000000', telecom: '4', authApp: 'sms' };
  it('휴대폰 문자: loginType 2·loginTypeLevel 1·authMethod 0, 보안문자 자동인식', () => {
    expect(medicalInput(p, 'r1')).toMatchObject({
      loginType: '2', loginTypeLevel: '1', authMethod: '0', secureNoYN: '1', telecom: '4', phoneNo: '01000000000', id: 'r1',
    });
  });
  it('간편인증 통신사 PASS 는 telecom 0~2 만 받으므로 알뜰폰(3~5)은 같은 망 통신사로 보낸다', () => {
    expect(medicalInput({ ...p, authApp: '5' }, 'r1')).toMatchObject({ loginType: '5', loginTypeLevel: '5', telecom: '1' });
    expect(medicalInput({ ...p, authApp: '5', telecom: '5' }, 'r1').telecom).toBe('2');
    expect(medicalInput({ ...p, authApp: '5', telecom: '0' }, 'r1').telecom).toBe('0');
  });
});

describe('내보험다보여 가입 생성 규칙(회원가입신청 문서)', () => {
  const who = { rrn: '9001011234567', phone: '01012345678' };
  const chk = (id: string, password: string) => checkCredit4uNewAccount({ id, password }, who);
  it('아이디는 영문으로 시작하는 영문·숫자 6~12자', () => {
    expect(chk('1hong01', 'Qz7!Wm4#Rp')).toContain('영문으로 시작');
    expect(chk('hong_01', 'Qz7!Wm4#Rp')).toContain('영문으로 시작');
    expect(chk('hong01', 'Qz7!Wm4#Rp')).toBeNull();
  });
  it('같은 문자 3번·연속 3자·아이디·생년월일·휴대폰 번호가 든 비밀번호는 막는다', () => {
    expect(chk('hong01', 'Qz7!Wm4#Rppp')).toContain('연속');
    expect(chk('hong01', 'Qz7!abc#Rp')).toContain('연속');
    expect(chk('hong01', 'Qz7!321#Rp')).toContain('연속');
    expect(chk('hong01', 'Qz!hong01#')).toContain('아이디');
    expect(chk('hong01', 'Qz!900101#')).toContain('생년월일');
    expect(chk('hong01', 'Q!12345678z')).toBeTruthy();
  });
  it('로그인 검사(checkCredit4uPassword)는 생성 규칙을 쓰지 않는다: 예전 계정을 막지 않는다', () => {
    expect(checkCredit4uPassword('abcd1234!')).toBeNull();
  });
});

describe('추가 인증 재요청 사유', () => {
  it('extraInfo.errorMessage 가 있으면 같은 단계로 다시 받으며 사유를 보여 준다(긴 숫자는 가림)', () => {
    const t = afterCodef('medical', medical, need2({ reqSMSAuthNo: '', errorMessage: '인증번호가 틀렸습니다 01012345678' }));
    expect(t.step.kind).toBe('sms');
    expect(t.notice).toContain('인증번호가 틀렸습니다');
    expect(t.notice).not.toContain('01012345678');
  });
});
