// CODEF 1차 요청 입력. 필드 이름·값(인증 앱 번호·통신사 번호·authMethod)은 CODEF 문서 기준이며 데모 키로 확인한다(spec §9).
// 기관 코드·심평원 조회 기간은 서버가 덮어쓴다. 비밀번호·주민번호 뒷자리는 CODEF 공개키로 암호화해 보낸다(spec §4.2).
// 심평원 identity 는 암호화 옵션이 없어 13자리 그대로 보낸다(AGENTS.md §5 예외 둘).

export interface Person {
  name: string;
  /** 주민번호 13자리(숫자만) */
  rrn: string;
  /** 휴대폰(숫자만) */
  phone: string;
  /** 0 SKT · 1 KT · 2 LG U+ · 3~5 알뜰폰(SKT·KT·LG U+망) */
  telecom: string;
  /** 간편인증 앱(loginTypeLevel). 'sms' 는 휴대폰 문자 인증(loginType 2) */
  authApp: string;
}
export const AUTH_APPS = [
  { value: 'sms', label: '휴대폰 문자' },
  { value: '1', label: '카카오톡' },
  { value: '6', label: '네이버' },
  { value: '8', label: '토스' },
  { value: '5', label: '통신사 PASS' },
] as const;
export const TELECOMS = [
  { value: '0', label: 'SKT' },
  { value: '1', label: 'KT' },
  { value: '2', label: 'LG U+' },
  // 알뜰폰은 망별로 따로 받는다(CODEF 계약정보·회원가입신청 문서 telecom 3~5)
  { value: '3', label: '알뜰폰(SKT망)' },
  { value: '4', label: '알뜰폰(KT망)' },
  { value: '5', label: '알뜰폰(LG U+망)' },
] as const;

export type Encrypt = (plain: string) => Promise<string>;

export function medicalInput(p: Person, requestId: string): Record<string, unknown> {
  const base = { userName: p.name, identity: p.rrn, phoneNo: p.phone, id: requestId };
  // 휴대폰 문자: loginType 2 + loginTypeLevel 1 + authMethod 0. 보안문자는 CODEF 자동인식(secureNoYN 1), 두 번 틀리면 고객이 입력
  if (p.authApp === 'sms')
    return { ...base, loginType: '2', loginTypeLevel: '1', authMethod: '0', telecom: p.telecom, secureNoYN: '1' };
  // 간편인증 통신사(PASS)는 telecom 0~2 만 받는다(알뜰폰은 같은 망 통신사로, CODEF 심평원 문서)
  return { ...base, loginType: '5', loginTypeLevel: p.authApp, telecom: String(Number(p.telecom) % 3) };
}

/** 휴대폰 번호를 010-0000-0000 모양으로(숫자 11자리까지, 10자리면 010-000-0000) */
export function phoneView(s: string): string {
  const d = s.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  const mid = d.length === 10 ? 3 : 4;
  return `${d.slice(0, 3)}-${d.slice(3, 3 + mid)}-${d.slice(3 + mid)}`;
}

// 내보험다보여 본인인증: identityEncYn "Y" 면 birthDate 는 yymmdd, identity 는 뒤 7자리 암호문(CODEF 계약정보·회원가입신청 문서)
async function identityFields(p: Person, enc: Encrypt): Promise<Record<string, unknown>> {
  return {
    userName: p.name,
    birthDate: p.rrn.slice(0, 6),
    identity: await enc(p.rrn.slice(6)),
    identityEncYn: 'Y',
    phoneNo: p.phone,
    telecom: p.telecom,
    authMethod: '0',
  };
}

/** 계약정보 조회. 본인인증이 필요하다고 하면(CF-12831) 본인인증 정보를 함께 보낸다 */
export async function insuranceInput(
  acc: { id: string; password: string },
  person: Person | null,
  enc: Encrypt,
): Promise<Record<string, unknown>> {
  return {
    id: acc.id,
    password: await enc(acc.password),
    type: '0',
    ...(person ? await identityFields(person, enc) : {}),
  };
}

/** 보험다모아 간편인증 앱(loginTypeLevel). 토스가 없어 토스를 고른 고객은 휴대폰 문자로 한다 */
export const DAMOA_AUTH_APPS = [
  { value: 'sms', label: '휴대폰 문자' },
  { value: '1', label: '카카오톡' },
  { value: '6', label: '네이버' },
  { value: '5', label: '통신사 PASS' },
] as const;
export const damoaAuthApp = (app: string) => (DAMOA_AUTH_APPS.some((a) => a.value === app) ? app : 'sms');

/**
 * 보험다모아 본인 정보(소유자동차·자동차보험정보·보험료계산 공통, CODEF 보험다모아 문서).
 * 문자 인증(loginType 4)은 주민번호 뒤 7자리를 암호화해 보낸다. 간편인증(6)은 13자리만 받아 그대로 보낸다(심평원과 같은 예외).
 */
export async function carInput(p: Person, enc: Encrypt): Promise<Record<string, unknown>> {
  const base = { userName: p.name, phoneNo: p.phone };
  const app = damoaAuthApp(p.authApp);
  if (app === 'sms')
    return {
      ...base,
      loginType: '4',
      telecom: p.telecom,
      birthDate: p.rrn.slice(0, 6),
      identity: await enc(p.rrn.slice(6)),
      identityEncYn: 'Y',
    };
  // 간편인증 통신사는 0~2(알뜰폰은 같은 망 통신사)
  return { ...base, loginType: '6', loginTypeLevel: app, telecom: String(Number(p.telecom) % 3), identity: p.rrn };
}

export async function registerInput(
  acc: { id: string; password: string; email: string },
  person: Person,
  enc: Encrypt,
): Promise<Record<string, unknown>> {
  // type "0": 1차 요청의 id·password·email 로 가입(본인인증 → 보안문자 → SMS/PASS → 이메일 인증번호)
  return {
    type: '0',
    id: acc.id,
    password: await enc(acc.password),
    email: acc.email,
    ...(await identityFields(person, enc)),
  };
}
