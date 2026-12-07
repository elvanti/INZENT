// CODEF 1차 요청 입력. 필드 이름·값(인증 앱 번호·통신사 번호·authMethod)은 CODEF 문서 기준이며 데모 키로 확인한다(spec §9).
// 기관 코드·심평원 조회 기간은 서버가 덮어쓴다. 비밀번호·주민번호 뒷자리는 CODEF 공개키로 암호화해 보낸다(spec §4.2).
// 심평원 identity 는 암호화 옵션이 없어 13자리 그대로 보낸다(AGENTS.md §5 예외 둘).

export interface Person {
  name: string;
  /** 주민번호 13자리(숫자만) */
  rrn: string;
  /** 휴대폰(숫자만) */
  phone: string;
  /** 0 SKT · 1 KT · 2 LG U+ */
  telecom: string;
  /** 간편인증 앱(loginTypeLevel) */
  authApp: string;
}
export const AUTH_APPS = [
  { value: '1', label: '카카오톡' },
  { value: '6', label: '네이버' },
  { value: '8', label: '토스' },
  { value: '5', label: '통신사 PASS' },
] as const;
export const TELECOMS = [
  { value: '0', label: 'SKT' },
  { value: '1', label: 'KT' },
  { value: '2', label: 'LG U+' },
] as const;

export type Encrypt = (plain: string) => Promise<string>;

/** 주민번호 13자리 → YYYYMMDD(7번째 자리로 세기) */
export function birthOf(rrn: string): string {
  const g = rrn[6] ?? '';
  const century = '1256'.includes(g) ? '19' : '3478'.includes(g) ? '20' : '18';
  return `${century}${rrn.slice(0, 6)}`;
}

export function medicalInput(p: Person, requestId: string): Record<string, unknown> {
  return {
    loginType: '5',
    loginTypeLevel: p.authApp,
    userName: p.name,
    identity: p.rrn,
    phoneNo: p.phone,
    telecom: p.telecom,
    id: requestId,
  };
}

async function identityFields(p: Person, enc: Encrypt): Promise<Record<string, unknown>> {
  return {
    userName: p.name,
    birthDate: birthOf(p.rrn),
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

export async function registerInput(
  acc: { id: string; password: string; email: string },
  person: Person,
  enc: Encrypt,
): Promise<Record<string, unknown>> {
  return { id: acc.id, password: await enc(acc.password), email: acc.email, ...(await identityFields(person, enc)) };
}
