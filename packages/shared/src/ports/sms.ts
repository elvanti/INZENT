// 근거: D-053 T2-6(FN-050·066), N35 부분 확정(발송 포트 + 로그 어댑터). 벤더·발신번호 등록·알림톡은 계약 후(미결).
// 발신 프로필은 서비스 대표번호 1개 기준(N35 (i)). 광고 문자 규칙 점검은 messaging 엔진(checkMessageAd)을 어댑터가 호출한다.
export interface SmsSenderProfile {
  /** 사전 등록된 발신번호(서비스 대표번호). */
  senderNumber: string;
  /** 광고 문자의 (광고) 뒤 전송자 명칭. */
  senderName?: string | undefined;
}
export interface SmsMessage {
  /** 수신번호(숫자·하이픈). */
  to: string;
  body: string;
  /** 광고성 여부. true 면 어댑터가 (광고) 표기·수신거부·야간 금지를 검사한다. */
  isAd: boolean;
  profile: SmsSenderProfile;
  /** 로그·감사용 템플릿 식별자(본문 대신 남긴다). 비밀·개인정보 금지, 열거형 id 만(`[\w-]{1,40}`). */
  templateId?: string | undefined;
  /** 'YYYY-MM-DDTHH:mm'(KST 벽시계). 비우면 지금. 야간 광고 점검에 쓴다. */
  sendAt?: string | undefined;
}
export type SmsRejectReason =
  | 'missing_ad_prefix'
  | 'missing_opt_out'
  | 'night_send'
  | 'invalid_recipient'
  | 'invalid_template_id'
  | 'invalid_send_at';
export type SmsSendResult =
  { ok: true; messageId: string } | { ok: false; reason: SmsRejectReason; issues: SmsRejectReason[] };
// 전송 실패 계약·idempotencyKey·알림톡 변수는 벤더 계약(N35) 후 추가한다(additive).
export interface SmsSender {
  send(message: SmsMessage): Promise<SmsSendResult>;
}
