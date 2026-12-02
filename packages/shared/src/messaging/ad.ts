// 광고성 문자 규칙. 근거: 정보통신망법 제50조(사전 수신 동의, 야간 21시~다음날 8시 별도 동의)와
// 같은 법 시행령 제61조(제목 첫 부분 '(광고)', 전송자 명칭·연락처, 무료 수신거부 방법 표시). [법률 검토] 문구는 제안이다.
// 어떤 문자가 광고인지(생일 축하만인지, 상품 안내가 섞였는지)는 설계사가 고른다. 이 엔진은 고른 대로 규칙만 적용한다.
import { normalizeMessageText } from './bytes.js';
import { formatMessagePhone } from './template.js';
import type { MessageSender } from './types.js';

export const MESSAGE_AD_PREFIX = '(광고)';
/** 야간 광고 시간(포함 시작, 제외 끝). */
export const MESSAGE_AD_NIGHT = { fromHour: 21, toHour: 8 } as const;

export interface MessageAdOptions {
  /** 무료 수신거부 전화번호(080 등). */
  optOutNumber: string;
}

/** 광고 문구로 감싸기: 맨 앞 '(광고)전송자 명칭', 끝에 연락처·무료 수신거부. 이미 붙어 있으면 다시 붙이지 않는다. */
/** 무료 수신거부 '방법'(번호)까지 있는지. '무료수신거부 방법은 아래 참고' 같은 문구만으로는 아니다 */
const OPT_OUT_RE = /무료\s*수신\s*거부\s*[:：]?\s*\d{3}/;

export function applyMessageAdFormat(body: string, sender: MessageSender, opts: MessageAdOptions): string {
  let text = normalizeMessageText(body).trim();
  // 빈 전송자 명칭은 설계사 이름으로(?? 는 빈 문자열을 넘긴다)
  const name = (sender.senderName?.trim() || sender.plannerName).trim();
  if (!text.startsWith(MESSAGE_AD_PREFIX)) text = `${MESSAGE_AD_PREFIX}${name}\n${text}`;
  if (!OPT_OUT_RE.test(text)) {
    text = `${text}\n\n문의 ${formatMessagePhone(sender.plannerPhone)}\n무료수신거부 ${formatMessagePhone(opts.optOutNumber)}`;
  }
  return text;
}

export type MessageAdIssue = 'missing_ad_prefix' | 'missing_opt_out' | 'night_send';

export const MESSAGE_AD_ISSUE_LABELS: Record<MessageAdIssue, string> = {
  missing_ad_prefix: "맨 앞에 '(광고)'가 없음",
  missing_opt_out: '무료 수신거부 방법이 없음',
  night_send: '밤 9시~아침 8시 광고는 별도 동의한 사람에게만',
};

/** 'YYYY-MM-DDTHH:mm' 이 야간 광고 시간인지. */
export function isMessageNightTime(at: string): boolean {
  const h = Number(at.slice(11, 13));
  return h >= MESSAGE_AD_NIGHT.fromHour || h < MESSAGE_AD_NIGHT.toHour;
}

/** 광고 문자 점검. 광고가 아니면 빈 목록. night_send 는 받는 사람이 야간 동의를 했으면 건너뛸 수 있다(수신자 단계에서 거른다). */
export function checkMessageAd(body: string, opts: { isAd: boolean; sendAt: string }): MessageAdIssue[] {
  if (!opts.isAd) return [];
  const text = normalizeMessageText(body).trim();
  const issues: MessageAdIssue[] = [];
  if (!text.startsWith(MESSAGE_AD_PREFIX)) issues.push('missing_ad_prefix');
  if (!OPT_OUT_RE.test(text)) issues.push('missing_opt_out');
  if (isMessageNightTime(opts.sendAt)) issues.push('night_send');
  return issues;
}

/** 야간이면 그날(또는 다음 날) 아침 8시로 미룬 시각. 야간이 아니면 그대로. */
export function deferMessageOutOfNight(at: string): string {
  if (!isMessageNightTime(at)) return at;
  const date = at.slice(0, 10);
  const h = Number(at.slice(11, 13));
  if (h < MESSAGE_AD_NIGHT.toHour) return `${date}T0${MESSAGE_AD_NIGHT.toHour}:00`;
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}T0${MESSAGE_AD_NIGHT.toHour}:00`;
}
