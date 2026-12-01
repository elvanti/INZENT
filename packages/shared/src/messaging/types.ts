// 문자 메시지 엔진의 데이터 모양. [제안] plan/scope-draft.md 3-4 후순위 '문자 대량·예약 발송' + bocare 2-4 문자자동발송 기준.
// 발송 벤더·발신번호는 미결(N35)이라 실제 발송은 이 엔진 밖이다. 이 엔진은 문구 만들기·종류/길이 판정·광고 규칙·수신자 거르기·예약 시각만 한다.
// 시각은 시간대 없는 현지 문자열('YYYY-MM-DDTHH:mm'). '지금'은 항상 인자로 받는다.

/** 존대/반말. bocare 는 고객마다 문구 유형을 고른다. */
export type MessageSpeech = 'polite' | 'casual';

export const MESSAGE_SPEECH_LABELS: Record<MessageSpeech, string> = { polite: '존대', casual: '반말' };

export interface MessageRecipient {
  id: string;
  customerId: string | null;
  name: string;
  /** 숫자만이 아니어도 된다(정리해서 쓴다). */
  phone: string;
  /** 고객별 호칭(예: '김민준 고객님', '어머님'). 비우면 '이름 + 님'. */
  honorific?: string | undefined;
  speech?: MessageSpeech | undefined;
  /** 광고성 정보 수신 동의. */
  adConsent?: boolean | undefined;
  /** 야간(21~08시) 광고 수신 별도 동의. */
  nightAdConsent?: boolean | undefined;
  /** 수신거부. */
  optedOut?: boolean | undefined;
  /** 치환에 쓸 추가 값(예: { 만기일: '12월 5일', 보험사: '삼성' }). */
  fields?: Readonly<Record<string, string>> | undefined;
}

/** 존대·반말 두 벌의 본문. 반말을 비우면 존대 문구를 쓴다. */
export interface MessageTemplate {
  polite: string;
  casual?: string | undefined;
  /** LMS·MMS 제목. */
  title?: string | undefined;
  /** 끝에 붙이는 보내는 사람 표시(최대 20자, bocare addSenderText). */
  signature?: string | undefined;
  /** 끝에 붙이는 링크(웹매거진 등). */
  link?: string | undefined;
}

/** 템플릿에 공통으로 넣는 설계사 정보. */
export interface MessageSender {
  plannerName: string;
  plannerPhone: string;
  /** 광고 문자의 (광고) 다음에 붙이는 전송자 명칭. 비우면 plannerName. */
  senderName?: string | undefined;
}

export type MessageKind = 'sms' | 'lms' | 'mms';

export const MESSAGE_KIND_LABELS: Record<MessageKind, string> = {
  sms: '단문(SMS)',
  lms: '장문(LMS)',
  mms: '그림(MMS)',
};

/** 단문 본문 상한(바이트). */
export const MESSAGE_SMS_MAX_BYTES = 90;
/** 장문·그림 본문 상한(바이트). */
export const MESSAGE_LMS_MAX_BYTES = 2000;
/** 장문·그림 제목 상한(바이트). [제안] 통신사·벤더마다 다르다. */
export const MESSAGE_TITLE_MAX_BYTES = 40;
/** 보내는 사람 표시 상한(글자, bocare). */
export const MESSAGE_SIGNATURE_MAX_CHARS = 20;
