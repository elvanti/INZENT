import { describe, expect, it } from 'vitest';
import {
  afterCodef,
  checkCredit4uEmail,
  mergeTwoWay,
  twoWayExtra,
  type Step,
} from '../../../src/features/unclaimed/model/customerFlow';
import { insuranceInput, phoneView, registerInput } from '../../../src/features/unclaimed/model/codefInputs';

// CODEF 내보험다보여 회원가입신청·계약정보 문서(developer.codef.io, 2026-08-24 판)와 맞춘다
const tw = { jobIndex: 0, threadIndex: 0, jti: 'jti-1', twoWayTimestamp: 1733600000000 };
const need2 = (extraInfo: Record<string, unknown>, method?: string) => ({
  code: 'CF-03002',
  message: '',
  extraMessage: '',
  data: { continue2Way: true, method, ...tw, extraInfo },
});
const ok = (data: unknown) => ({ code: 'CF-00000', message: '', extraMessage: '', data });
const reg: Step = { kind: 'insurance', mode: 'register', needIdentity: false };
const person = { name: '홍길동', rrn: '9001011234567', phone: '01000000000', telecom: '0', authApp: '1' };
const enc = async (s: string) => `enc(${s})`;

describe('내보험다보여 본인인증 필드', () => {
  it('birthDate 는 yymmdd(6자리), identity 는 뒤 7자리 암호문', async () => {
    const i = await insuranceInput({ id: 'hong01', password: 'Pass!word9' }, person, enc);
    expect(i).toMatchObject({ birthDate: '900101', identity: 'enc(1234567)', identityEncYn: 'Y' });
    const r = await registerInput({ id: 'hong01', password: 'Pass!word9', email: 'a@naver.com' }, person, enc);
    expect(r).toMatchObject({ birthDate: '900101', type: '0', email: 'a@naver.com' });
  });
});

describe('내보험다보여 가입', () => {
  it('SMS 뒤 이메일 인증번호(reqEmailAuthNo) 단계, 2way 는 emailAuthNo', () => {
    const sms: Step = { kind: 'sms', api: 'register', twoWay: tw, needIdentity: false };
    const t = afterCodef('register', sms, need2({ reqEmailAuthNo: 'true' }));
    expect(t.step).toEqual({ kind: 'email', api: 'register', twoWay: tw, needIdentity: false });
    expect(twoWayExtra(t.step, '123456')).toEqual({ emailAuthNo: '123456', is2Way: true, twoWayInfo: tw });
  });

  it('extraInfo 에 빈 키가 다 와도 값이 있는 요청(보안문자 그림)을 고른다', () => {
    const t = afterCodef('register', reg, need2({ reqSecureNo: 'iVBO', reqSMSAuthNo: '', commSimpleAuth: '', reqEmailAuthNo: '' }));
    expect(t.step.kind).toBe('secure');
  });

  it('응답이 성공이어도 resRegistrationStatus 가 "0"이면 실패 사유를 알리고 가입 입력으로', () => {
    const t = afterCodef('register', reg, ok({ resRegistrationStatus: '0', resResultDesc: '이미 가입된 회원입니다' }));
    expect(t.step).toEqual(reg);
    expect(t.notice).toContain('이미 가입된 회원입니다');
  });

  it('가입 성공(resRegistrationStatus "1")은 registered 로 알린다(화면이 같은 아이디로 바로 조회)', () => {
    const t = afterCodef('register', reg, ok({ resRegistrationStatus: '1', resLoginId: 'hong01' }));
    expect(t.registered).toBe(true);
  });

  it('가입 오류 코드는 알아듣게(이미 등록된 아이디·이메일 도메인 등)', () => {
    expect(afterCodef('register', reg, { code: 'CF-13349', message: '', extraMessage: '', data: {} }).notice).toContain('이미 등록된 아이디');
    expect(afterCodef('register', reg, { code: 'CF-13343', message: '', extraMessage: '', data: {} }).notice).toContain('이메일');
  });

  it('이미 가입된 주민번호(CF-12069)면 가입 대신 로그인 입력으로 보내고 그렇게 안내한다', () => {
    const t = afterCodef('register', reg, {
      code: 'CF-12069',
      message: '',
      extraMessage: '이미 가입된 주민등록번호입니다.',
      data: {},
    });
    expect(t.step).toEqual({ kind: 'insurance', mode: 'login', needIdentity: false });
    expect(t.notice).toContain('로그인해 주세요');
  });

  it('이메일은 내보험다보여가 받는 도메인만', () => {
    expect(checkCredit4uEmail('a@naver.com')).toBeNull();
    expect(checkCredit4uEmail('a@kakao.com')).toBeNull();
    expect(checkCredit4uEmail('a@gmail.com')).toContain('naver.com');
  });
});

describe('추가 인증 누적', () => {
  it('SMS 요청은 1차 입력 + 앞 보안문자 값 + SMS 값(twoWayInfo 는 최신, 새로고침 표시는 빼고)', () => {
    let acc = {};
    acc = mergeTwoWay(acc, { secureNo: '1234', secureNoRefresh: '0', is2Way: true, twoWayInfo: { a: 1 } });
    expect(acc).toEqual({ secureNo: '1234' });
    acc = mergeTwoWay(acc, { smsAuthNo: '5555', is2Way: true, twoWayInfo: { a: 2 } });
    expect(acc).toEqual({ secureNo: '1234', smsAuthNo: '5555' });
  });
});

describe('입력 모양', () => {
  it('휴대폰 번호는 010-0000-0000', () => {
    expect(phoneView('01012345678')).toBe('010-1234-5678');
    expect(phoneView('0101234567')).toBe('010-123-4567');
    expect(phoneView('0101')).toBe('010-1');
    expect(phoneView('010')).toBe('010');
  });
});
