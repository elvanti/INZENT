// 근거: stack-proposal §6 이메일(초대·가입 인증), decisions D-002a(재설정·알림 메일). 벤더 미결(SES/Resend).
// 필드는 문서에 없어 최소형(to·subject·text)이다.
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}
export interface Mailer {
  send(message: MailMessage): Promise<{ messageId: string }>;
}
