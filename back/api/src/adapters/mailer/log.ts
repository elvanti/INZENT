// 개발 전용 Mailer: 메일 전문(재설정·초대 링크 토큰 포함)을 콘솔에 찍는다. 그래서 운영 설정은 log 메일러를 거부하고(config.ts),
// 이 클래스도 운영 환경 이름으로는 만들어지지 않는다(이중 장치).
import type { MailMessage, Mailer } from '@bozone/shared';

export class LogMailer implements Mailer {
  private n = 0;
  constructor(
    env: string,
    private readonly write: (line: string) => void = (line) => console.info(line),
  ) {
    if (env === 'production') throw new Error('LogMailer 는 운영에서 쓸 수 없다(토큰이 로그에 남는다)');
  }

  async send(m: MailMessage): Promise<{ messageId: string }> {
    this.n += 1;
    this.write(`[dev-mail ${this.n}] to=${m.to} subject=${m.subject}\n${m.text}`);
    return { messageId: `dev-${this.n}` };
  }
}
