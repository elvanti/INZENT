// 고객 링크 단계 상태 기계(순수). 생년월일 확인·제출은 화면이 하고, 여기서는 CODEF 응답으로 다음 단계를 고른다.
// 진료 내역(심평원, 간편인증) → 보험 계약(내보험다보여, 아이디 로그인 또는 가입) → 보안문자 → (필요하면) SMS/PASS
// → 자동차보험(보험다모아, 건너뛸 수 있음) → 보내기
import type {
  CodefCredit4uData,
  CodefHiraData,
  CoverageMatcher,
  MedicalProcedure,
  MedicalVisit,
  PaidRecord,
  UnclaimedPolicy,
} from '@inzent/shared';
import {
  codefHiraHistory,
  fromCodefContracts,
  fromCodefCredit4u,
  fromCodefHira,
  type CoverageStatistic,
  type HiraHistory,
  type CarContract,
  type DamoaCar,
  type InsuranceContract,
} from '@inzent/shared';
import { codefMessage, masked } from './codefMessages';

/** car·carInfo·carFee: 보험다모아 소유자동차·자동차보험정보·보험료계산 */
export type CodefApi = 'medical' | 'insurance' | 'register' | 'car' | 'carInfo' | 'carFee';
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
  | { kind: 'secure'; api: CodefApi; twoWay: TwoWayInfo; image: string; needIdentity: boolean }
  | { kind: 'sms'; api: CodefApi; twoWay: TwoWayInfo; needIdentity: boolean }
  | { kind: 'pass'; api: 'insurance' | 'register' | 'car'; twoWay: TwoWayInfo; needIdentity: boolean }
  // 가입 마지막 단계: 가입 이메일로 받은 인증번호
  | { kind: 'email'; api: 'register'; twoWay: TwoWayInfo; needIdentity: boolean }
  // 보험 계약까지 끝난 뒤: 자동차보험 갱신 보험료 비교(고객이 건너뛸 수 있다)
  | { kind: 'car' }
  | { kind: 'ready' };
export interface Transition {
  step: Step;
  /** 고객에게 보일 안내(오류·가입 완료) */
  notice?: string;
  /** 그 API 조회가 끝났을 때 받은 data(엔진 입력으로 바꿀 것) */
  done?: { api: 'medical' | 'insurance' | 'car'; data: unknown };
  /** 가입 성공: 화면이 같은 아이디·비밀번호로 바로 계약 조회를 이어 간다 */
  registered?: boolean;
}

const SUCCESS = 'CF-00000';
const NEED_2WAY = 'CF-03002';

function needIdentityOf(from: Step): boolean {
  return 'needIdentity' in from ? from.needIdentity : false;
}
/** 그 API 의 입력 단계(오류가 나면 여기서 다시 시작한다) */
function formOf(api: CodefApi, needIdentity: boolean): Step {
  if (api === 'medical') return { kind: 'medical' };
  if (api === 'car' || api === 'carInfo' || api === 'carFee') return { kind: 'car' };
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

/**
 * 추가 인증 종류. extraInfo 는 요청하지 않은 키도 빈 값으로 함께 올 수 있어(CODEF 문서 예시)
 * 값이 든 키 → method 이름 → 키가 있는지 순으로 본다.
 */
function twoWayKind(extra: Record<string, unknown>, method: unknown): 'secure' | 'email' | 'sms' | 'simple' | null {
  const filled = (k: string) => typeof extra[k] === 'string' && (extra[k] as string).length > 0;
  if (filled('reqSecureNo')) return 'secure';
  if (filled('reqEmailAuthNo')) return 'email';
  if (filled('reqSMSAuthNo')) return 'sms';
  if (filled('commSimpleAuth')) return 'simple';
  const m = typeof method === 'string' ? method : '';
  if (/secure/i.test(m)) return 'secure';
  if (/email/i.test(m)) return 'email';
  if (/sms/i.test(m)) return 'sms';
  if (/simple/i.test(m)) return 'simple';
  if ('reqEmailAuthNo' in extra) return 'email';
  if ('reqSMSAuthNo' in extra) return 'sms';
  if ('commSimpleAuth' in extra) return 'simple';
  if ('reqSecureNo' in extra) return 'secure';
  return null;
}

export function afterCodef(api: CodefApi, from: Step, res: CodefResult): Transition {
  const needIdentity = needIdentityOf(from);
  if (res.code === SUCCESS) {
    if (api === 'medical') return { step: formOf('insurance', false), done: { api, data: res.data } };
    if (api === 'insurance') return { step: { kind: 'car' }, done: { api, data: res.data } };
    if (api === 'car') return { step: { kind: 'ready' }, done: { api, data: res.data } };
    if (api === 'carInfo' || api === 'carFee') return { step: { kind: 'ready' } };
    // 가입은 응답 코드가 성공이어도 resRegistrationStatus 로 결과가 갈린다(CODEF 회원가입신청 문서)
    const r = (res.data ?? {}) as { resRegistrationStatus?: unknown; resResultDesc?: unknown };
    if (r.resRegistrationStatus === '1')
      return { step: formOf('insurance', false), notice: '내보험다보여 가입이 끝났습니다.', registered: true };
    const why = typeof r.resResultDesc === 'string' && r.resResultDesc.trim() ? r.resResultDesc.trim() : null;
    return {
      step: formOf('register', needIdentity),
      notice: why ? `가입하지 못했습니다: ${why}` : '가입하지 못했습니다. 입력한 내용을 확인해 다시 시도해 주세요.',
    };
  }
  const d = (res.data ?? {}) as Record<string, unknown>;
  if (res.code === NEED_2WAY && d.continue2Way === true) {
    const extra = (d.extraInfo ?? {}) as Record<string, unknown>;
    const twoWay = twoWayOf(d);
    const kind = twoWayKind(extra, d.method);
    // 틀린 인증번호·보안문자를 다시 받을 때 CODEF 가 extraInfo.errorMessage 에 사유를 준다(회원가입신청 문서)
    const why =
      typeof extra.errorMessage === 'string' && extra.errorMessage.trim() ? masked(extra.errorMessage.trim()) : null;
    const again = why ? { notice: why } : {};
    if (kind === 'secure')
      return { step: { kind: 'secure', api, twoWay, image: String(extra.reqSecureNo ?? ''), needIdentity }, ...again };
    if (api === 'register' && kind === 'email') return { step: { kind: 'email', api, twoWay, needIdentity }, ...again };
    if (kind === 'sms') return { step: { kind: 'sms', api, twoWay, needIdentity }, ...again };
    if (kind === 'simple')
      return {
        step:
          api === 'medical'
            ? { kind: 'medicalWait', twoWay }
            : api === 'insurance' || api === 'register' || api === 'car'
              ? { kind: 'pass', api, twoWay, needIdentity }
              : formOf(api, needIdentity),
        ...again,
      };
    return {
      step: formOf(api, needIdentity),
      notice: '추가 인증 방식을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    };
  }
  // 이미 가입된 주민번호(CF-12069)면 가입이 아니라 로그인할 고객이다
  if (api === 'register' && res.code === 'CF-12069')
    return { step: formOf('insurance', needIdentity), notice: codefMessage(res.code, res.message, res.extraMessage) };
  const relogin = res.code === 'CF-12827';
  return {
    step: formOf(relogin && api === 'register' ? 'register' : api, needIdentity || res.code === 'CF-12831'),
    notice: codefMessage(res.code, res.message, res.extraMessage),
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
    case 'email':
      return { emailAuthNo: answer, is2Way: true, twoWayInfo: step.twoWay };
    default:
      throw new Error('추가 인증 단계가 아닙니다.');
  }
}

/**
 * 앞 추가 인증 값 누적. SMS·PASS 요청은 1차 입력 + 보안문자 값 + SMS 값을 함께 보낸다(CODEF 문서 "추가인증 처리방식").
 * twoWayInfo·is2Way 는 매 요청 최신 값을 쓰고, 보안문자 새로고침 표시는 다음 요청에 남기지 않는다.
 */
export function mergeTwoWay(acc: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> {
  const next = { ...acc, ...extra };
  for (const k of ['twoWayInfo', 'is2Way', 'secureNoRefresh']) delete next[k];
  return next;
}

/** 내보험다보여 가입 이메일이 받는 도메인(CODEF 회원가입신청 문서) */
const CREDIT4U_EMAIL_DOMAINS = [
  'naver.com',
  'hanmail.net',
  'daum.net',
  'nate.com',
  'korea.kr',
  'kcredit.or.kr',
  'korea.com',
  'yahoo.com',
  'goe.go.kr',
  'chol.com',
  'sen.go.kr',
  'gyo6.net',
  'jnu.ac.kr',
  'kakao.com',
];
export function checkCredit4uEmail(email: string): string | null {
  const m = /^[^@\s]+@([^@\s]+\.[^@\s]+)$/.exec(email.trim());
  if (!m) return '이메일 주소를 확인해 주세요.';
  return CREDIT4U_EMAIL_DOMAINS.includes(m[1]!.toLowerCase())
    ? null
    : '내보험다보여는 naver.com, daum.net, hanmail.net, kakao.com, nate.com 등 정해진 메일만 받습니다. 그 메일 주소를 넣어 주세요.';
}

/** 내보험다보여 규칙(spec §3). 어기면 CODEF 가 CF-12827 을 주므로 화면에서 먼저 막는다. 통과면 null */
export function checkCredit4uId(id: string): string | null {
  return /^.{6,12}$/.test(id) ? null : '아이디는 6~12자입니다.';
}
export function checkCredit4uPassword(pw: string): string | null {
  const ok = /^.{9,20}$/.test(pw) && /[A-Za-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
  return ok ? null : '비밀번호는 9~20자에 영문·숫자·특수문자를 섞어야 합니다.';
}

/** 같은 문자 3번(aaa·111) 또는 1씩 오르내리는 3자(abc·123·cba) */
function hasRun3(s: string): boolean {
  for (let i = 0; i + 2 < s.length; i++) {
    const [a, b, c] = [s.charCodeAt(i), s.charCodeAt(i + 1), s.charCodeAt(i + 2)];
    if (!/^[a-z]{3}$|^\d{3}$/.test(s.slice(i, i + 3))) continue;
    if (b - a === c - b && Math.abs(b - a) <= 1) return true;
  }
  return false;
}

/**
 * 내보험다보여 가입 때만 보는 생성 규칙(CODEF 회원가입신청 문서 "입력부 특이사항").
 * 로그인에는 쓰지 않는다: 예전 규칙으로 만든 계정을 화면이 막으면 안 된다. 통과면 null
 */
export function checkCredit4uNewAccount(
  acc: { id: string; password: string },
  person: { rrn: string; phone: string },
): string | null {
  if (!/^[A-Za-z][A-Za-z0-9]{5,11}$/.test(acc.id))
    return '아이디는 영문으로 시작하는 영문·숫자 6~12자입니다(특수문자 불가).';
  const pw = acc.password;
  const bad = checkCredit4uPassword(pw);
  if (bad) return bad;
  if (hasRun3(pw.toLowerCase()))
    return '비밀번호에 같은 문자 3번(aaa·111)이나 연속된 문자 3개(abc·123)를 넣을 수 없습니다.';
  const lower = pw.toLowerCase();
  const phone = person.phone.replace(/\D/g, '');
  if (
    lower.includes(acc.id.toLowerCase()) ||
    (person.rrn.length >= 6 && pw.includes(person.rrn.slice(0, 6))) ||
    (phone.length >= 10 && pw.includes(phone.slice(3)))
  )
    return '비밀번호에 아이디·생년월일·휴대폰 번호를 넣을 수 없습니다.';
  return null;
}

const SEOUL_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** 서울 날짜로 오늘부터 years 년 전까지. 2/29 의 n년 전은 2/28(서버와 같은 규칙) */
export function lookbackRange(now: Date, years = 3): { from: string; to: string } {
  const to = SEOUL_DAY.format(now);
  const [y, m, d] = to.split('-').map(Number) as [number, number, number];
  const day = m === 2 && d === 29 ? 28 : d;
  return { from: `${y - years}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`, to };
}
/** 심평원 조회 기간(spec §10): 고지의무가 5년을 본다. 서버도 같은 기간으로 덮어쓴다 */
export const HIRA_YEARS = 5;

interface InsurancePart {
  policies: UnclaimedPolicy[];
  payments: PaidRecord[] | null;
  skipped: { notInsured: number; unmatchedRiders: number };
}
/** 심평원 응답 중 판정에 쓰는 목록만(그 밖의 키는 버린다) */
export type HiraLists = Pick<CodefHiraData, 'resBasicTreatList' | 'resDetailTreatList' | 'resPrescribeDrugList'>;
/** 옛 제출본: 미청구 엔진 입력만 담았다(고지의무에는 못 쓴다) */
export interface SubmissionV1 {
  version: 1;
  fetchedAt: string;
  medical: { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } };
  insurance: InsurancePart;
}
/**
 * 설계사 화면이 읽는 제출본. 판정 결과가 아니라 입력을 보내 규칙이 바뀌어도 다시 판정할 수 있다(spec §4).
 * 심평원은 목록 원본(5년)을 담아 미청구·고지의무가 각자 바꿔 쓴다(spec §10)
 */
export interface SubmissionV2 {
  version: 2;
  fetchedAt: string;
  medical: { lists: HiraLists[]; range: { from: string; to: string } };
  insurance: InsurancePart;
}
/**
 * v2 + 고객이 가진 보험(카드·보장분석)과 보장별 연령대 통계(리포트용). cars 는 2026-12-09 뒤 제출본에만 있다.
 * damoa 는 고객이 보험다모아 자동차보험 비교까지 마친 제출본에만 있다(2026-12-14)
 */
export interface SubmissionV3 {
  version: 3;
  fetchedAt: string;
  medical: SubmissionV2['medical'];
  insurance: InsurancePart & { contracts: InsuranceContract[]; statistics: CoverageStatistic[]; cars?: CarContract[] };
  damoa?: { cars: DamoaCar[] };
}
export type UnclaimedSubmission = SubmissionV1 | SubmissionV2 | SubmissionV3;

export function buildSubmission(
  medicalData: unknown,
  insuranceData: unknown,
  ctx: {
    insuredName: string;
    range: { from: string; to: string };
    matcher: CoverageMatcher;
    now: Date;
    /** 보험다모아 비교를 마쳤으면 그 차량들(건너뛰었으면 없음) */
    damoa?: DamoaCar[];
  },
): SubmissionV3 {
  const raw = (Array.isArray(medicalData) ? medicalData : [medicalData]) as (CodefHiraData | null)[];
  return {
    version: 3,
    fetchedAt: ctx.now.toISOString(),
    medical: {
      lists: raw
        .filter((d): d is CodefHiraData => d != null)
        .map((d) => ({
          resBasicTreatList: d.resBasicTreatList ?? [],
          resDetailTreatList: d.resDetailTreatList ?? [],
          resPrescribeDrugList: d.resPrescribeDrugList ?? [],
        })),
      range: ctx.range,
    },
    insurance: {
      ...fromCodefCredit4u(insuranceData as CodefCredit4uData, ctx.matcher, ctx.insuredName),
      ...fromCodefContracts(insuranceData as CodefCredit4uData, ctx.insuredName),
    },
    ...(ctx.damoa && { damoa: { cars: ctx.damoa } }),
  };
}

/** 미청구 엔진의 진료 입력(v1 은 담긴 그대로, v2 는 목록 원본에서) */
export function medicalOf(sub: UnclaimedSubmission): SubmissionV1['medical'] {
  return sub.version === 1 ? sub.medical : fromCodefHira(sub.medical.lists, sub.medical.range);
}
/** 고지의무 입력. v1 은 처방·5년 자료가 없어 null(다시 조회 필요) */
export function hiraHistoryOf(sub: UnclaimedSubmission): HiraHistory | null {
  return sub.version === 1 ? null : codefHiraHistory(sub.medical.lists);
}
/** 가진 보험 계약. v3 전 제출본은 null(다시 조회 필요) */
export function contractsOf(sub: UnclaimedSubmission): InsuranceContract[] | null {
  return sub.version === 3 ? sub.insurance.contracts : null;
}
/** 자동차보험 계약. 담기 전 제출본은 null(다시 조회 필요) */
export function carsOf(sub: UnclaimedSubmission): CarContract[] | null {
  return sub.version === 3 ? (sub.insurance.cars ?? null) : null;
}
/** 보험다모아 자동차보험 비교. 비교하지 않은(건너뛰었거나 그 전) 제출본은 null */
export function damoaOf(sub: UnclaimedSubmission): DamoaCar[] | null {
  return sub.version === 3 ? (sub.damoa?.cars ?? null) : null;
}
