import { signingLinkBlock } from './lifecycle.js';
import { parseSigningTime, requireSigningNow } from './time.js';
import {
  SIGNING_LINK_DEFAULTS,
  type SigningLink,
  type SigningLinkPolicy,
  type SigningLinkReason,
  type SigningLinkResult,
} from './types.js';

const HOUR = 60 * 60 * 1000;

/** 생년월일을 YYMMDD로. YYMMDD·YYYYMMDD, 구분자 `-`·`.`·공백 허용. 없는 날짜·형식 불량은 null. */
export function normalizeSigningBirthDate(input: string): string | null {
  const m = /^(\d{2}|\d{4})[-. ]?(\d{2})[-. ]?(\d{2})$/.exec(input.trim());
  if (!m) return null;
  const [, yy, mm, dd] = m as unknown as [string, string, string, string];
  // 6자리는 연도를 모르므로 윤년(2000년)으로 날짜 범위만 본다.
  const year = yy.length === 4 ? Number(yy) : 2000;
  const d = new Date(Date.UTC(year, Number(mm) - 1, Number(dd)));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== Number(mm) - 1 || d.getUTCDate() !== Number(dd)) return null;
  return `${yy.slice(-2)}${mm}${dd}`;
}

/**
 * previousAttempts: 검증에 쓴 행의 시도 수. 저장할 때 반드시 조건부로 쓴다
 * (`UPDATE ... SET attempts = $new, status = $new WHERE id = $id AND attempts = $previousAttempts AND status = 'opened'`,
 * 0행이면 다시 읽고 재검증). 그렇지 않으면 같은 행을 읽은 동시 요청 N개가 시도 1회로 N번 추측할 수 있다.
 */
export type SigningVerifyResult =
  | { ok: true; link: SigningLink; previousAttempts: number }
  | { ok: false; reason: SigningLinkReason; link: SigningLink; remaining: number; previousAttempts: number };

/**
 * 결과 저장은 previousAttempts로 조건부 갱신해야 한다(위 타입 설명).
 * 고객의 2차 확인. 열람 상태에서만 받는다.
 * 틀리면 시도 +1, maxAttempts에 닿으면 영구 잠김. 형식이 틀린 입력은 맞을 수 없으므로 세지 않는다.
 */
export function verifySigningSecondFactor(
  link: SigningLink,
  input: { birthDate: string; phoneLast4?: string | null },
  expected: { birthDate: string; phoneLast4?: string | null },
  now: string,
): SigningVerifyResult {
  const previousAttempts = link.attempts;
  const block = signingLinkBlock(link, now);
  const remaining = block ? 0 : Math.max(0, link.maxAttempts - link.attempts);
  const no = (reason: SigningLinkReason, l = link, left = remaining): SigningVerifyResult => ({
    ok: false,
    reason,
    link: l,
    remaining: left,
    previousAttempts,
  });

  if (block) return no(block);
  if (link.status !== 'opened') return no('not_opened');

  const withPhone = link.secondFactor === 'birth_date+phone_last4';
  const want = normalizeSigningBirthDate(expected.birthDate);
  const wantPhone = expected.phoneLast4 ?? link.recipientPhoneLast4;
  if (!want || (withPhone && !/^\d{4}$/.test(wantPhone ?? ''))) return no('invalid_row');

  const got = normalizeSigningBirthDate(input.birthDate);
  const gotPhone = input.phoneLast4?.trim() ?? '';
  if (!got || (withPhone && !/^\d{4}$/.test(gotPhone))) return no('malformed');

  if (got === want && (!withPhone || gotPhone === wantPhone)) return { ok: true, link, previousAttempts };

  const attempts = link.attempts + 1;
  const locked = attempts >= link.maxAttempts;
  const next: SigningLink = { ...link, attempts, status: locked ? 'locked' : link.status };
  return no(locked ? 'locked' : 'mismatch', next, Math.max(0, link.maxAttempts - attempts));
}

/**
 * 고객 제출. 열람 + 2차 확인 통과(verified) + 확인할 때 쓴 토큰의 해시가 지금 행의 해시와 같을 때만.
 * 재발송으로 토큰이 바뀐 뒤 옛 링크 세션이 제출하는 것을 막는다.
 */
export function submitSigningLink(
  link: SigningLink,
  now: string,
  ctx: { verified: boolean; verifiedTokenHash: string },
): SigningLinkResult {
  const block = signingLinkBlock(link, now);
  if (block) return { ok: false, reason: block };
  if (link.status !== 'opened') return { ok: false, reason: 'not_opened' };
  if (!ctx.verified || ctx.verifiedTokenHash.toLowerCase() !== link.tokenHash.toLowerCase()) {
    return { ok: false, reason: 'not_verified' };
  }
  return { ok: true, link: { ...link, status: 'submitted', submittedAt: now } };
}

/**
 * 재발송. 토큰 원문을 저장하지 않으므로 새 토큰 해시로 교체한다(옛 링크는 더 이상 맞지 않음).
 * 유효기간은 새로 시작, 2차 확인 시도 수는 유지.
 */
export function planSigningLinkResend(
  link: SigningLink,
  now: string,
  newTokenHash: string,
  policy: Partial<SigningLinkPolicy> = {},
): SigningLinkResult {
  const n = requireSigningNow(now);
  const p = { ...SIGNING_LINK_DEFAULTS, ...policy };
  const block = signingLinkBlock(link, now);
  if (block) return { ok: false, reason: block };
  if (link.sentCount >= p.maxSends) return { ok: false, reason: 'send_limit' };
  if (link.lastSentAt && n - parseSigningTime(link.lastSentAt) < p.resendCooldownSeconds * 1000) {
    return { ok: false, reason: 'cooldown' };
  }
  return {
    ok: true,
    link: {
      ...link,
      tokenHash: newTokenHash,
      sentCount: link.sentCount + 1,
      lastSentAt: now,
      expiresAt: new Date(n + p.ttlHours * HOUR).toISOString(),
    },
  };
}

/** 사유 코드별 안내 문구. 고객 화면·설계사 화면 공용. 개인정보를 넣지 않는다. */
export const SIGNING_LINK_REASON_MESSAGES: Record<SigningLinkReason, string> = {
  no_roles: '서명할 사람을 한 명 이상 고르세요.',
  unknown_role: '알 수 없는 서명 역할이 있습니다.',
  duplicate_role: '같은 서명 역할이 두 번 들어갔습니다.',
  open_link_exists: '이 청구에는 아직 열려 있는 서명 링크가 있습니다. 재발송하거나 회수한 뒤 새로 보내세요.',
  phone_required: '휴대폰 뒷자리 확인을 쓰려면 받는 분 휴대폰 뒷자리 4개가 필요합니다.',
  bad_phone: '휴대폰 뒷자리는 숫자 4개입니다.',
  expired: '링크 유효기간이 지났습니다. 담당 설계사에게 새 링크를 요청하세요.',
  revoked: '담당 설계사가 회수한 링크입니다. 새 링크를 확인하세요.',
  locked: '확인 정보를 여러 번 잘못 입력해 링크가 잠겼습니다. 담당 설계사에게 새 링크를 요청하세요.',
  submitted: '이미 제출을 마친 링크입니다.',
  invalid_row: '링크 정보를 확인할 수 없습니다. 담당 설계사에게 문의하세요.',
  not_opened: '링크를 먼저 열어 주세요.',
  not_verified: '본인 확인을 먼저 마쳐 주세요.',
  send_limit: '이 링크는 더 보낼 수 없습니다. 회수한 뒤 새 링크를 만드세요.',
  cooldown: '방금 보냈습니다. 잠시 뒤 다시 보내세요.',
  mismatch: '입력한 정보가 맞지 않습니다.',
  malformed: '생년월일 6자리(예: 850307)로 입력하세요.',
};
