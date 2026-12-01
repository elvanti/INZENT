// Mailer(shared 포트)의 SMTP 구현(D-048). 운영은 SES SMTP, 로컬은 mailpit.
// 메일 본문에는 재설정·초대 링크 토큰이 들어간다. 그래서 이 어댑터는 본문·수신자를 어디에도 기록하지 않는다:
// nodemailer logger·debug 를 끄고, 오류 메시지에는 SMTP 코드만 남기며 원인 객체(cause)를 붙이지 않는다(로거가 cause 를 직렬화할 수 있음).
import nodemailer from 'nodemailer';
import type { MailMessage, Mailer } from '@bozone/shared';

/** 테스트에서 가짜를 넣을 수 있게 sendMail 하나만 요구한다. */
export interface MailTransport {
  sendMail(mail: { from: string; to: string; subject: string; text: string }): Promise<{ messageId?: string }>;
}

export interface SmtpMailerOptions {
  host: string;
  port: number;
  /** true: 연결부터 TLS(465). false: 평문 연결 후 STARTTLS */
  secure: boolean;
  /** STARTTLS 를 반드시 성공해야 보낸다(운영에서 강제). false 면 서버가 지원할 때만 올린다(mailpit 개발용) */
  requireTLS: boolean;
  auth?: { user: string; pass: string };
  from: string;
}

/** SMTP 전송 실패. 메시지에는 단계·코드만 있고 수신자·본문·서버 응답 원문은 없다. */
export class MailerError extends Error {
  override name = 'MailerError';
  constructor(
    message: string,
    readonly code?: string,
    readonly responseCode?: number,
  ) {
    super(message);
  }
}

// 헤더 주입 방지: 한 줄 값만 받는다(nodemailer 도 정규화하지만 경계에서 먼저 거부한다)
const ONE_LINE = /^[^\r\n]+$/;

export class SmtpMailer implements Mailer {
  constructor(
    private readonly transport: MailTransport,
    private readonly from: string,
  ) {}

  static create(o: SmtpMailerOptions): SmtpMailer {
    const transport = nodemailer.createTransport({
      host: o.host,
      port: o.port,
      secure: o.secure,
      requireTLS: o.requireTLS,
      ...(o.auth && { auth: o.auth }),
      logger: false,
      debug: false,
    });
    return new SmtpMailer(transport as unknown as MailTransport, o.from);
  }

  async send(m: MailMessage): Promise<{ messageId: string }> {
    if (!ONE_LINE.test(m.to) || !ONE_LINE.test(m.subject)) throw new MailerError('메일 헤더 값이 올바르지 않다');
    try {
      const r = await this.transport.sendMail({ from: this.from, to: m.to, subject: m.subject, text: m.text });
      return { messageId: r.messageId ?? '' };
    } catch (e) {
      const { code, responseCode } = (e ?? {}) as { code?: string; responseCode?: number };
      throw new MailerError(
        `smtp 전송 실패${code ? ` (${code}${responseCode ? ` ${responseCode}` : ''})` : ''}`,
        code,
        responseCode,
      );
    }
  }
}
