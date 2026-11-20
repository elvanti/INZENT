// SmtpMailer·LogMailer 단위 테스트: 가짜 transport 로 보내는 값과 오류 매핑, 토큰이 메일 밖(로그·오류)에 남지 않는지 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LogMailer } from '../../../src/adapters/mailer/log';
import { MailerError, SmtpMailer, type MailTransport } from '../../../src/adapters/mailer/smtp';

const TOKEN = 'RAW-RESET-TOKEN-abcdef0123456789';
const reset = {
  to: 'user@example.com',
  subject: '[보존] 비밀번호 재설정',
  text: `아래 링크는 30분 동안 한 번만 쓸 수 있습니다.\nhttps://app.example.com/reset-password#token=${TOKEN}`,
};

function fake(impl?: MailTransport['sendMail']) {
  const sent: Parameters<MailTransport['sendMail']>[0][] = [];
  const transport: MailTransport = {
    sendMail: async (m) => {
      sent.push(m);
      return impl ? impl(m) : { messageId: '<m1@example.com>' };
    },
  };
  return { sent, mailer: new SmtpMailer(transport, 'bozone <no-reply@example.com>') };
}

afterEach(() => vi.restoreAllMocks());

describe('SmtpMailer(가짜 transport)', () => {
  it('보내는 주소·수신자·제목·본문(링크 포함)을 그대로 넘기고 messageId 를 돌려준다', async () => {
    const { sent, mailer } = fake();
    expect(await mailer.send(reset)).toEqual({ messageId: '<m1@example.com>' });
    expect(sent).toEqual([{ from: 'bozone <no-reply@example.com>', ...reset }]);
  });

  it('전송 오류는 MailerError(코드만)로 바꾸고, 수신자·본문·토큰·서버 응답 원문은 메시지와 속성에 없다', async () => {
    const original = Object.assign(new Error(`Invalid login: 535 for ${reset.to} ${TOKEN}`), {
      code: 'EAUTH',
      responseCode: 535,
      response: `535 Authentication Credentials Invalid ${TOKEN}`,
    });
    const err = await fake(async () => {
      throw original;
    })
      .mailer.send(reset)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MailerError);
    expect((err as MailerError).message).toBe('smtp 전송 실패 (EAUTH 535)');
    expect(err).toMatchObject({ code: 'EAUTH', responseCode: 535 });
    expect((err as Error).cause).toBeUndefined();
    const dump = JSON.stringify({ ...(err as object), message: (err as Error).message, stack: (err as Error).stack });
    expect(dump).not.toContain(TOKEN);
    expect(dump).not.toContain(reset.to);
  });

  it('코드 없는 오류도 MailerError 로 감싼다', async () => {
    await expect(
      fake(async () => {
        throw new Error('socket hang up');
      }).mailer.send(reset),
    ).rejects.toThrow(/^smtp 전송 실패$/);
  });

  it('헤더 주입(수신자·제목의 줄바꿈)은 보내기 전에 거부한다', async () => {
    const { sent, mailer } = fake();
    await expect(mailer.send({ ...reset, to: 'a@example.com\r\nBcc: x@evil.test' })).rejects.toThrow(MailerError);
    await expect(mailer.send({ ...reset, subject: 'hi\nBcc: x@evil.test' })).rejects.toThrow(MailerError);
    expect(sent).toEqual([]);
  });

  it('보내는 동안 콘솔에 아무것도 쓰지 않는다(토큰이 로그로 새지 않음)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation(() => {}),
    );
    await fake().mailer.send(reset);
    await fake(async () => {
      throw Object.assign(new Error(TOKEN), { code: 'ECONNECTION' });
    })
      .mailer.send(reset)
      .catch(() => {});
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('create: nodemailer transport 를 만든다(연결하지 않음)', () => {
    const m = SmtpMailer.create({ host: '127.0.0.1', port: 1025, secure: false, requireTLS: true, from: 'a@b.test' });
    expect(m).toBeInstanceOf(SmtpMailer);
  });
});

describe('LogMailer(개발 전용)', () => {
  it('개발에서는 링크까지 한 줄로 남긴다', async () => {
    const lines: string[] = [];
    const m = new LogMailer('development', (l) => lines.push(l));
    expect(await m.send(reset)).toEqual({ messageId: 'dev-1' });
    expect(lines[0]).toContain(TOKEN);
  });
  it('운영 환경 이름으로는 만들 수 없다(config 거부와 이중 장치)', () => {
    expect(() => new LogMailer('production')).toThrow(/운영에서 쓸 수 없다/);
  });
});
