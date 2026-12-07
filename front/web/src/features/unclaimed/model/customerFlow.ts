// 고객 링크 단계 상태 기계(순수). 생년월일 확인·제출은 화면이 하고, 여기서는 CODEF 응답으로 다음 단계를 고른다.
// 진료 내역(심평원, 간편인증) → 보험 계약(내보험다보여, 아이디 로그인 또는 가입) → 보안문자 → (필요하면) SMS/PASS → 보내기
import type {
  CodefCredit4uData,
  CodefHiraData,
  CoverageMatcher,
  MedicalProcedure,
  MedicalVisit,
  PaidRecord,
  UnclaimedPolicy,
} from '@inzent/shared';
import { fromCodefCredit4u, fromCodefHira } from '@inzent/shared';
import { codefMessage } from './codefMessages';

export type CodefApi = 'medical' | 'insurance' | 'register';
export interface CodefResult {
  code: string;
  message: string;
  extraMessage: string;
  data: unknown;
}
export interface TwoWayInfo {
  jobIndex: number;
  threadIndex: number;
  jti: string;
  twoWayTimestamp: number;
}
export type Step =
  | { kind: 'medical' }
  | { kind: 'medicalWait'; twoWay: TwoWayInfo }
  | { kind: 'insurance'; mode: 'login' | 'register'; needIdentity: boolean }
  // 추가 인증 단계도 needIdentity 를 들고 간다: 보안문자를 틀려 입력으로 돌아갈 때 본인인증 정보를 다시 빼면 같은 오류로 호출 한도만 쓴다
  | { kind: 'secure'; api: 'insurance' | 'register'; twoWay: TwoWayInfo; image: string; needIdentity: boolean }
  | { kind: 'sms'; api: 'insurance' | 'register'; twoWay: TwoWayInfo; needIdentity: boolean }
  | { kind: 'pass'; api: 'insurance' | 'register'; twoWay: TwoWayInfo; needIdentity: boolean }
  | { kind: 'ready' };
export interface Transition {
  step: Step;
  /** 고객에게 보일 안내(오류·가입 완료) */
  notice?: string;
  /** 그 API 조회가 끝났을 때 받은 data(엔진 입력으로 바꿀 것) */
  done?: { api: 'medical' | 'insurance'; data: unknown };
}

const SUCCESS = 'CF-00000';
const NEED_2WAY = 'CF-03002';

function needIdentityOf(from: Step): boolean {
  return 'needIdentity' in from ? from.needIdentity : false;
}
/** 그 API 의 입력 단계(오류가 나면 여기서 다시 시작한다) */
function formOf(api: CodefApi, needIdentity: boolean): Step {
  if (api === 'medical') return { kind: 'medical' };
  return { kind: 'insurance', mode: api === 'register' ? 'register' : 'login', needIdentity };
}

function twoWayOf(d: Record<string, unknown>): TwoWayInfo {
  return {
    jobIndex: Number(d.jobIndex),
    threadIndex: Number(d.threadIndex),
    jti: String(d.jti ?? ''),
    twoWayTimestamp: Number(d.twoWayTimestamp),
  };
}

export function afterCodef(api: CodefApi, from: Step, res: CodefResult): Transition {
  const needIdentity = needIdentityOf(from);
  if (res.code === SUCCESS) {
    if (api === 'medical') return { step: formOf('insurance', false), done: { api, data: res.data } };
    if (api === 'insurance') return { step: { kind: 'ready' }, done: { api, data: res.data } };
    return { step: formOf('insurance', false), notice: '내보험다보여 가입이 끝났습니다. 만든 아이디로 조회해 주세요.' };
  }
  const d = (res.data ?? {}) as Record<string, unknown>;
  if (res.code === NEED_2WAY && d.continue2Way === true) {
    const extra = (d.extraInfo ?? {}) as Record<string, unknown>;
    const twoWay = twoWayOf(d);
    if (api !== 'medical' && (typeof extra.reqSecureNo === 'string' || d.method === 'secureNo'))
      return { step: { kind: 'secure', api, twoWay, image: String(extra.reqSecureNo ?? ''), needIdentity } };
    if (api !== 'medical' && ('reqSMSAuthNo' in extra || d.method === 'smsAuthNo'))
      return { step: { kind: 'sms', api, twoWay, needIdentity } };
    if ('commSimpleAuth' in extra || d.method === 'simpleAuth')
      return {
        step: api === 'medical' ? { kind: 'medicalWait', twoWay } : { kind: 'pass', api, twoWay, needIdentity },
      };
    return {
      step: formOf(api, needIdentity),
      notice: '추가 인증 방식을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    };
  }
  const relogin = res.code === 'CF-12827';
  return {
    step: formOf(relogin && api === 'register' ? 'register' : api, needIdentity || res.code === 'CF-12831'),
    notice: codefMessage(res.code, `${res.message} ${res.extraMessage}`),
  };
}

/** 2way 요청에 1차 입력 위에 더할 값. 보안문자 새로 받기는 refresh */
export function twoWayExtra(step: Step, answer = '', refresh = false): Record<string, unknown> {
  switch (step.kind) {
    case 'medicalWait':
    case 'pass':
      return { simpleAuth: '1', is2Way: true, twoWayInfo: step.twoWay };
    case 'secure':
      return { secureNo: answer, secureNoRefresh: refresh ? '1' : '0', is2Way: true, twoWayInfo: step.twoWay };
    case 'sms':
      return { smsAuthNo: answer, is2Way: true, twoWayInfo: step.twoWay };
    default:
      throw new Error('추가 인증 단계가 아닙니다.');
  }
}

/** 내보험다보여 규칙(spec §3). 어기면 CODEF 가 CF-12827 을 주므로 화면에서 먼저 막는다. 통과면 null */
export function checkCredit4uId(id: string): string | null {
  return /^.{6,12}$/.test(id) ? null : '아이디는 6~12자입니다.';
}
export function checkCredit4uPassword(pw: string): string | null {
  const ok = /^.{9,20}$/.test(pw) && /[A-Za-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
  return ok ? null : '비밀번호는 9~20자에 영문·숫자·특수문자를 섞어야 합니다.';
}

const SEOUL_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** 조회 기간: 서울 날짜로 오늘부터 3년 전까지(소멸시효). 2/29 의 3년 전은 2/28(서버와 같은 규칙) */
export function lookbackRange(now: Date): { from: string; to: string } {
  const to = SEOUL_DAY.format(now);
  const [y, m, d] = to.split('-').map(Number) as [number, number, number];
  const day = m === 2 && d === 29 ? 28 : d;
  return { from: `${y - 3}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`, to };
}

/** 설계사 화면이 읽는 제출본(엔진 입력). 판정 결과가 아니라 입력을 보내 규칙이 바뀌어도 다시 판정할 수 있다(spec §4) */
export interface UnclaimedSubmission {
  version: 1;
  fetchedAt: string;
  medical: { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } };
  insurance: {
    policies: UnclaimedPolicy[];
    payments: PaidRecord[] | null;
    skipped: { notInsured: number; unmatchedRiders: number };
  };
}

export function buildSubmission(
  medicalData: unknown,
  insuranceData: unknown,
  ctx: { insuredName: string; range: { from: string; to: string }; matcher: CoverageMatcher; now: Date },
): UnclaimedSubmission {
  return {
    version: 1,
    fetchedAt: ctx.now.toISOString(),
    medical: fromCodefHira(medicalData as CodefHiraData | CodefHiraData[], ctx.range),
    insurance: fromCodefCredit4u(insuranceData as CodefCredit4uData, ctx.matcher, ctx.insuredName),
  };
}
