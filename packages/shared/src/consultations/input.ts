// 상담등록 입력 정리·검증. bocare 상담등록 폼(회원명·연락처·상담 단계·상담일·오전/오후·시·분(5분 단위)·장소·상담내용)을 따른다.
// 화면은 원시 입력을 그대로 넘기고, 이 함수가 정리한 값이나 칸별 오류 목록을 돌려준다.
import { CONSULT_STAGES, type ConsultPlace, type ConsultStage, type LocalDateTime } from './types.js';

/** [제안] 상담내용 최대 길이. bocare 고객 메모(4,000자)와 같게 둔다. */
export const CONSULT_MEMO_MAX = 4000;
/** [제안] 이름 최대 길이. */
export const CONSULT_NAME_MAX = 50;

export interface ConsultationRawInput {
  customerId?: string | null | undefined;
  customerName?: string | undefined;
  phone?: string | undefined;
  stage?: string | undefined;
  /** 'YYYY-MM-DD' */
  date?: string | undefined;
  /** 'am' | 'pm' */
  noon?: string | undefined;
  /** '1'~'12' */
  hour?: string | number | undefined;
  /** '0'~'55', 5분 단위 */
  minute?: string | number | undefined;
  memo?: string | undefined;
  address?: string | undefined;
  addressDetail?: string | undefined;
}

export interface ConsultationInput {
  customerId: string | null;
  customerName: string;
  phone: string | null;
  stage: ConsultStage;
  at: LocalDateTime;
  memo: string;
  place: ConsultPlace | null;
}

export type ConsultationField = 'customerName' | 'phone' | 'stage' | 'date' | 'time' | 'memo' | 'address';

export interface ConsultationFieldError {
  field: ConsultationField;
  message: string;
}

export type ConsultationParseResult =
  { ok: true; value: ConsultationInput } | { ok: false; errors: ConsultationFieldError[] };

const trim = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** 휴대폰·일반 전화 숫자만 남긴다. 빈 값이면 null, 형식이 틀리면 false. */
export function normalizeConsultPhone(raw: string | undefined): string | null | false {
  const digits = (raw ?? '').replace(/[\s\-().]/g, '');
  if (digits === '') return null;
  if (!/^\d+$/.test(digits)) return false;
  if (/^01[016789]\d{7,8}$/.test(digits)) return digits;
  if (/^0\d{8,10}$/.test(digits)) return digits;
  return false;
}

/** 실제로 있는 날짜인지(윤년 포함). */
export function isValidLocalDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= (days[mo - 1] ?? 0);
}

/** 오전/오후·12시간 → 'HH:mm'. 형식이 틀리면 null. 오전 12시 = 00시, 오후 12시 = 12시. */
export function toTime24(
  noon: string | undefined,
  hour: string | number | undefined,
  minute: string | number | undefined,
): string | null {
  if (noon !== 'am' && noon !== 'pm') return null;
  // 빈 값은 Number('') = 0 이라 '00분'으로 통과했다 — 고르지 않은 것으로 본다
  if (hour === undefined || minute === undefined || String(hour).trim() === '' || String(minute).trim() === '')
    return null;
  const h = Number(hour);
  const mi = Number(minute);
  if (!Number.isInteger(h) || h < 1 || h > 12) return null;
  if (!Number.isInteger(mi) || mi < 0 || mi > 55 || mi % 5 !== 0) return null;
  const h24 = (h % 12) + (noon === 'pm' ? 12 : 0);
  return `${String(h24).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

/** 'HH:mm' → 화면용 '오후 2:05'. */
export function formatTime12(time: string): string {
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const noon = hh < 12 ? '오전' : '오후';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${noon} ${h12}:${String(mm).padStart(2, '0')}`;
}

export function parseConsultationInput(raw: ConsultationRawInput): ConsultationParseResult {
  const errors: ConsultationFieldError[] = [];

  const customerName = trim(raw.customerName);
  if (customerName === '') errors.push({ field: 'customerName', message: '고객 이름을 입력하세요.' });
  else if (customerName.length > CONSULT_NAME_MAX)
    errors.push({ field: 'customerName', message: `이름은 ${CONSULT_NAME_MAX}자 이하로 입력하세요.` });

  const phone = normalizeConsultPhone(raw.phone);
  if (phone === false) errors.push({ field: 'phone', message: '전화번호 형식이 올바르지 않습니다.' });

  const stage = (CONSULT_STAGES as readonly string[]).includes(raw.stage ?? '') ? (raw.stage as ConsultStage) : null;
  if (stage === null) errors.push({ field: 'stage', message: '상담 단계를 고르세요.' });

  const date = trim(raw.date);
  if (!isValidLocalDate(date)) errors.push({ field: 'date', message: '상담일을 바르게 입력하세요.' });

  const time = toTime24(raw.noon, raw.hour, raw.minute);
  if (time === null) errors.push({ field: 'time', message: '상담 시각(오전/오후·시·분)을 고르세요.' });

  const memo = (raw.memo ?? '').trim();
  if (memo.length > CONSULT_MEMO_MAX)
    errors.push({
      field: 'memo',
      message: `상담내용은 ${CONSULT_MEMO_MAX.toLocaleString('ko-KR')}자 이하로 입력하세요.`,
    });

  const address = trim(raw.address);
  const detail = trim(raw.addressDetail);
  if (address === '' && detail !== '')
    errors.push({ field: 'address', message: '상세 주소만 따로 입력할 수 없습니다.' });

  if (errors.length > 0 || stage === null || time === null || phone === false) return { ok: false, errors };

  const customerId = raw.customerId ? raw.customerId : null;
  return {
    ok: true,
    value: {
      customerId,
      customerName,
      phone,
      stage,
      at: `${date}T${time}`,
      memo,
      place: address === '' ? null : detail === '' ? { address } : { address, detail },
    },
  };
}
