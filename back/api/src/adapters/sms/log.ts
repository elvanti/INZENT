// 개발·벤더 계약 전 SmsSender: 실제 발송 없음. 로그에는 마스킹된 수신번호·본문 길이·템플릿 id만 남긴다(본문·링크 토큰 0).
// 광고 문자는 messaging 엔진(checkMessageAd) 위반 시 발송을 거부한다. 야간 판정은 sendAt(KST 벽시계) 기준.
import {
  checkMessageAd,
  type SmsMessage,
  type SmsRejectReason,
  type SmsSendResult,
  type SmsSender,
} from '@inzent/shared';

/** 010-1234-5678 → 010-****-5678 (숫자 11/10자리 지원, 그 외는 뒤 4자리만). */
export function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}-****-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-***-${d.slice(6)}`;
  return d.length > 4 ? `****${d.slice(-4)}` : '****';
}

const kstNow = (now: () => number) => new Date(now() + 9 * 3600_000).toISOString().slice(0, 16);

export class LogSmsSender implements SmsSender {
  private n = 0;
  constructor(
    private readonly write: (line: string) => void = (line) => console.info(line),
    private readonly now: () => number = Date.now,
  ) {}

  async send(m: SmsMessage): Promise<SmsSendResult> {
    const digits = m.to.replace(/\D/g, '');
    const issues: SmsRejectReason[] = /^01\d{8,9}$/.test(digits) ? [] : ['invalid_recipient'];
    // templateId 는 열거형 id 만(로그에 그대로 찍힌다). 형식이 아니면 거부하고 로그에도 쓰지 않는다.
    const tplOk = m.templateId === undefined || /^[\w-]{1,40}$/.test(m.templateId);
    if (!tplOk) issues.push('invalid_template_id');
    const tpl = tplOk ? (m.templateId ?? '-') : '(invalid)';
    // sendAt 은 'YYYY-MM-DDTHH:mm' 만(야간 판정이 HH 를 자른다). 아니면 거부.
    const sendAtOk = m.sendAt === undefined || /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(m.sendAt);
    if (!sendAtOk) issues.push('invalid_send_at');
    else issues.push(...checkMessageAd(m.body, { isAd: m.isAd, sendAt: m.sendAt ?? kstNow(this.now) }));
    if (issues.length > 0) {
      this.write(`[dev-sms reject] to=${maskPhone(m.to)} template=${tpl} issues=${issues.join(',')}`);
      return { ok: false, reason: issues[0]!, issues };
    }
    this.n += 1;
    this.write(`[dev-sms ${this.n}] to=${maskPhone(m.to)} template=${tpl} ad=${m.isAd} bodyLen=${m.body.length}`);
    return { ok: true, messageId: `dev-sms-${this.n}` };
  }
}
