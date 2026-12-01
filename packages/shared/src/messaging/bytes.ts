// 길이·종류 판정. 국내 문자는 완성형 한글(CP949/EUC-KR) 기준으로 센다: 영문·숫자·기호(ASCII) 1바이트, 한글·한자·전각 2바이트.
// CP949 에 없는 글자(이모지 등)는 휴대폰에서 깨지거나 벤더가 거부하므로 따로 알린다. [제안] 허용 목록은 자주 쓰는 기호 위주의 근사치다.
import { MESSAGE_LMS_MAX_BYTES, MESSAGE_SMS_MAX_BYTES, MESSAGE_TITLE_MAX_BYTES, type MessageKind } from './types.js';

/** 자주 쓰는 KS X 1001 기호(2바이트). */
const KS_SYMBOLS = new Set([
  ...'·‥…¨〃―∥＼∼‘’“”〔〕〈〉《》「」『』【】±×÷≠≤≥∞∴°′″℃Å￠￡￥♂♀∠⊥⌒∂∇≡≒§※☆★○●◎◇◆□■△▲▽▼→←↑↓↔〓≪≫√∽∝∵∫∬∈∋⊆⊇⊂⊃∪∩∧∨￢⇒⇔∀∃´～ˇ˘˝˚˙¸˛¡¿ː∮∑∏¤℉‰◁◀▷▶♤♠♡♥♧♣⊙◈▣◐◑▒▤▥▨▧▦▩♨☏☎☜☞¶†‡↕↗↙↖↘♭♩♪♬㉿㈜№㏇™㏂㏘℡€®ⅰⅱⅲⅳⅴⅵⅶⅷⅸⅹⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮㉠㉡㉢㉣㉤㉥㉦㉧㉨㉩㉪㉫㉬㉭㈀㈁㈂㈃㈄㈅㈆㈇㈈㈉㈊㈋㈌㈍⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽￦',
]);

/** 이 글자가 문자로 보낼 수 있는 글자인지. */
export function isMessageSafeChar(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp === 0x0a || cp === 0x09) return true;
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xac00 && cp <= 0xd7a3) return true; // 한글 음절(CP949 확장 완성형 포함)
  if (cp >= 0x3131 && cp <= 0x318e) return true; // 호환 자모(ㄱ, ㅏ …)
  if (cp >= 0x4e00 && cp <= 0x9fff) return true; // 한자(근사치)
  if (cp >= 0xff01 && cp <= 0xff5e) return true; // 전각 영숫자·기호
  if (cp >= 0x3000 && cp <= 0x3003) return true; // 전각 공백·、。〃
  return KS_SYMBOLS.has(ch);
}

/** 줄바꿈을 LF 하나로 맞춘다(CRLF·CR → LF). */
export function normalizeMessageText(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** 바이트 수. ASCII·LF 1, 그 밖 2(보낼 수 없는 글자도 2로 센다). */
export function messageByteLength(text: string): number {
  let n = 0;
  for (const ch of normalizeMessageText(text)) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp <= 0x7f ? 1 : 2;
  }
  return n;
}

/** 보낼 수 없는 글자(겹치면 한 번만, 나온 순서). */
export function messageUnsafeChars(text: string): string[] {
  const out: string[] = [];
  for (const ch of normalizeMessageText(text)) if (!isMessageSafeChar(ch) && !out.includes(ch)) out.push(ch);
  return out;
}

export type MessageLengthIssue = 'empty' | 'too_long' | 'title_too_long' | 'unsafe_chars';

export interface MessageClassification {
  /** 이미지가 있으면 mms, 본문 90바이트 이하·제목 없음이면 sms, 그 밖 lms. 너무 길면 null. */
  kind: MessageKind | null;
  bytes: number;
  titleBytes: number;
  /** 지금 종류의 본문 상한. */
  limit: number;
  unsafe: string[];
  issues: MessageLengthIssue[];
}

/**
 * 본문·제목·이미지 여부로 종류를 정한다.
 * 제목을 넣으면 SMS 로 보낼 수 없어 LMS 가 된다(bocare 도 제목 선택 시 장문).
 */
export function classifyMessage(
  body: string,
  opts: { title?: string | undefined; hasImage?: boolean | undefined } = {},
): MessageClassification {
  const bytes = messageByteLength(body);
  const title = (opts.title ?? '').trim();
  const titleBytes = messageByteLength(title);
  const unsafe = messageUnsafeChars(`${title}${body}`);
  const issues: MessageLengthIssue[] = [];
  if (normalizeMessageText(body).trim() === '') issues.push('empty');
  let kind: MessageKind | null = opts.hasImage ? 'mms' : bytes <= MESSAGE_SMS_MAX_BYTES && title === '' ? 'sms' : 'lms';
  const limit = kind === 'sms' ? MESSAGE_SMS_MAX_BYTES : MESSAGE_LMS_MAX_BYTES;
  if (bytes > MESSAGE_LMS_MAX_BYTES) {
    issues.push('too_long');
    kind = null;
  }
  if (titleBytes > MESSAGE_TITLE_MAX_BYTES) issues.push('title_too_long');
  if (unsafe.length > 0) issues.push('unsafe_chars');
  return { kind, bytes, titleBytes, limit, unsafe, issues };
}

// ---- MMS 그림 ----

export interface MessageImageInfo {
  /** MIME 형식(예: 'image/jpeg'). */
  type: string;
  /** 바이트. */
  size: number;
  width: number;
  height: number;
}

export type MessageImageIssue = 'not_jpeg' | 'too_large_file' | 'too_large_size';

/** bocare 기준 [제안]: JPG, 300KB 이하, 1500×1440 이하. */
export const MESSAGE_IMAGE_RULES = { maxBytes: 300 * 1024, maxWidth: 1500, maxHeight: 1440 } as const;

export function checkMessageImage(img: MessageImageInfo): MessageImageIssue[] {
  const issues: MessageImageIssue[] = [];
  if (img.type !== 'image/jpeg') issues.push('not_jpeg');
  if (img.size > MESSAGE_IMAGE_RULES.maxBytes) issues.push('too_large_file');
  if (img.width > MESSAGE_IMAGE_RULES.maxWidth || img.height > MESSAGE_IMAGE_RULES.maxHeight)
    issues.push('too_large_size');
  return issues;
}
