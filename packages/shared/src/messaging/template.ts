// 문구 치환(bocare 호칭·존대/반말). 자리표시는 {이름} 꼴. 알 수 없는 자리표시는 그대로 두고 알린다(값을 지어내지 않는다).
import { normalizeMessageText } from './bytes.js';
import {
  MESSAGE_SIGNATURE_MAX_CHARS,
  type MessageRecipient,
  type MessageSender,
  type MessageSpeech,
  type MessageTemplate,
} from './types.js';

/** 기본 자리표시. 수신자 fields 에 있는 이름도 자리표시로 쓸 수 있다. */
export const MESSAGE_TOKENS = {
  호칭: '고객별 호칭(없으면 이름+님)',
  이름: '고객 이름',
  설계사: '설계사 이름',
  연락처: '설계사 연락처',
} as const;
export type MessageToken = keyof typeof MESSAGE_TOKENS;

const TOKEN_RE = /\{([^{}\s]{1,20})\}/g;

/** 본문에 쓰인 자리표시 이름(겹치면 한 번, 나온 순서). */
export function messageTokensIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN_RE)) if (!out.includes(m[1] as string)) out.push(m[1] as string);
  return out;
}

/** 이 수신자에게 쓸 호칭. */
export function messageHonorific(r: Pick<MessageRecipient, 'name' | 'honorific'>): string {
  const h = (r.honorific ?? '').trim();
  if (h) return h;
  const name = r.name.trim();
  return name ? `${name}님` : '고객님';
}

/** 전화번호를 보이는 꼴로(010-1234-5678). 숫자가 아니면 그대로. */
export function formatMessagePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (/^01\d{8,9}$/.test(d))
    return d.length === 10
      ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
      : `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (/^0\d{8,10}$/.test(d))
    return d.startsWith('02')
      ? `02-${d.slice(2, -4)}-${d.slice(-4)}`
      : `${d.slice(0, 3)}-${d.slice(3, -4)}-${d.slice(-4)}`;
  return raw.trim();
}

export interface RenderedMessage {
  speech: MessageSpeech;
  /** 서명·링크까지 붙인 본문(광고 표기는 ad.ts 가 따로 붙인다). */
  body: string;
  /** 값이 없어 치환하지 못한 자리표시(본문에 {이름} 그대로 남는다). */
  missing: string[];
}

/** 수신자 한 명의 본문. 존대/반말은 수신자 설정을 따르고, 반말 문구가 비면 존대 문구를 쓴다. */
export function renderMessage(
  template: MessageTemplate,
  recipient: MessageRecipient,
  sender: MessageSender,
): RenderedMessage {
  const speech: MessageSpeech = recipient.speech === 'casual' && (template.casual ?? '').trim() ? 'casual' : 'polite';
  const source = speech === 'casual' ? (template.casual as string) : template.polite;
  const values: Record<string, string> = {
    ...recipient.fields,
    호칭: messageHonorific(recipient),
    이름: recipient.name.trim(),
    설계사: sender.plannerName.trim(),
    연락처: formatMessagePhone(sender.plannerPhone),
  };
  const missing: string[] = [];
  let body = normalizeMessageText(source).replace(TOKEN_RE, (whole, key: string) => {
    // 자기 속성만({toString} 같은 상속 이름은 값이 아니다 — 함수에 trim 을 불러 전체 묶음이 실패했다)
    const v = Object.hasOwn(values, key) ? values[key] : undefined;
    if (v === undefined || v.trim() === '') {
      if (!missing.includes(key)) missing.push(key);
      return whole;
    }
    return v;
  });
  const tail = [template.signature?.trim().slice(0, MESSAGE_SIGNATURE_MAX_CHARS), template.link?.trim()].filter(
    Boolean,
  );
  if (tail.length > 0) body = `${body.replace(/\s+$/, '')}\n\n${tail.join('\n')}`;
  return { speech, body: body.trim(), missing };
}
