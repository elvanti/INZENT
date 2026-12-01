// 수신자 거르기와 한 번에 보낼 묶음 만들기(미리보기). 실제 발송은 벤더 어댑터(N35) 몫이다.
import { applyMessageAdFormat, checkMessageAd, isMessageNightTime, type MessageAdIssue } from './ad.js';
import { classifyMessage, type MessageClassification } from './bytes.js';
import { renderMessage } from './template.js';
import type { MessageKind, MessageRecipient, MessageSender, MessageSpeech, MessageTemplate } from './types.js';

/** 휴대폰 번호만(문자 수신 가능): 010·011·016·017·018·019, 10~11자리. */
export function normalizeMessageMobile(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  return /^01[016789]\d{7,8}$/.test(d) && (d.startsWith('010') ? d.length === 11 : true) ? d : null;
}

export type MessageSkipReason = 'invalid_phone' | 'duplicate' | 'opted_out' | 'no_ad_consent' | 'night_no_consent';

export const MESSAGE_SKIP_LABELS: Record<MessageSkipReason, string> = {
  invalid_phone: '휴대폰 번호가 아님',
  duplicate: '같은 번호가 이미 있음',
  opted_out: '수신거부',
  no_ad_consent: '광고 수신 동의 없음',
  night_no_consent: '야간 광고 동의 없음',
};

export interface MessageBatchOptions {
  isAd: boolean;
  /** 보낼 시각(지금 보내기면 지금). 야간 광고 판단에 쓴다. */
  sendAt: string;
  hasImage?: boolean | undefined;
  /** 광고일 때 필요. */
  optOutNumber?: string | undefined;
}

export interface MessageBatchItem {
  recipient: MessageRecipient;
  phone: string;
  speech: MessageSpeech;
  text: string;
  classification: MessageClassification;
  missing: string[];
}

export interface MessageBatch {
  items: MessageBatchItem[];
  skipped: { recipient: MessageRecipient; reason: MessageSkipReason }[];
  /** 종류별 건수(너무 길어 못 보내는 건 error). */
  counts: Record<MessageKind | 'error', number>;
  /** 받는 사람과 상관없는 광고 규칙 문제(광고 표기 누락 등). 야간은 수신자별로 거른다. */
  adIssues: MessageAdIssue[];
  /** 치환하지 못한 자리표시가 남은 건수. */
  missingCount: number;
}

/**
 * 순서: 번호 정리 → 같은 번호 중복(앞 사람 우선) → 수신거부 → 광고 동의 → 야간 광고 동의.
 * 광고면 본문을 광고 형식으로 감싼 뒤 길이를 잰다(광고 표기도 바이트에 들어간다).
 */
export function buildMessageBatch(
  template: MessageTemplate,
  recipients: readonly MessageRecipient[],
  sender: MessageSender,
  opts: MessageBatchOptions,
): MessageBatch {
  const night = opts.isAd && isMessageNightTime(opts.sendAt);
  const seen = new Set<string>();
  const batch: MessageBatch = {
    items: [],
    skipped: [],
    counts: { sms: 0, lms: 0, mms: 0, error: 0 },
    adIssues: [],
    missingCount: 0,
  };
  for (const r of recipients) {
    const phone = normalizeMessageMobile(r.phone);
    const skip = (reason: MessageSkipReason) => batch.skipped.push({ recipient: r, reason });
    if (!phone) skip('invalid_phone');
    else if (seen.has(phone)) skip('duplicate');
    else if (r.optedOut) skip('opted_out');
    else if (opts.isAd && !r.adConsent) skip('no_ad_consent');
    else if (night && !r.nightAdConsent) skip('night_no_consent');
    else {
      seen.add(phone);
      const rendered = renderMessage(template, r, sender);
      const text =
        opts.isAd && opts.optOutNumber
          ? applyMessageAdFormat(rendered.body, sender, { optOutNumber: opts.optOutNumber })
          : rendered.body;
      const classification = classifyMessage(text, { title: template.title, hasImage: opts.hasImage });
      batch.items.push({
        recipient: r,
        phone,
        speech: rendered.speech,
        text,
        classification,
        missing: rendered.missing,
      });
      batch.counts[classification.kind ?? 'error']++;
      if (rendered.missing.length > 0) batch.missingCount++;
    }
  }
  if (opts.isAd) {
    // 광고 표기는 수신자와 상관없이 같은 꼴이라 첫 건(없으면 존대 문구)으로 본다. 야간은 위에서 수신자별로 걸렀다.
    const sample = batch.items[0]?.text ?? template.polite;
    batch.adIssues = checkMessageAd(sample, opts).filter((i) => i !== 'night_send');
  }
  return batch;
}
