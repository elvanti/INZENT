import { PARTY_ROLES } from '../codes.js';
import { parseSigningTime, requireSigningNow } from './time.js';
import {
  SIGNING_LINK_DEFAULTS,
  type SigningLink,
  type SigningLinkPartyRole,
  type SigningLinkPolicy,
  type SigningLinkReason,
  type SigningLinkResult,
  type SigningLinkSecondFactor,
  type SigningLinkStatus,
} from './types.js';

const HOUR = 60 * 60 * 1000;
const OPEN: ReadonlySet<SigningLinkStatus> = new Set(['pending', 'opened']);
const fail = (reason: SigningLinkReason): SigningLinkResult => ({ ok: false, reason });

const SECOND_FACTORS: ReadonlySet<string> = new Set(['birth_date', 'birth_date+phone_last4']);
const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;

/**
 * 행을 믿을 수 없으면 true: 날짜를 읽을 수 없거나, 시도·발송 횟수가 0 이상 정수가 아니거나,
 * 시도 한도가 1 이상 정수가 아니거나, 2차 확인 방식이 알 수 없는 값. 잠금 카운터가 열린 채로 새지 않게 막는다.
 */
function isBadRow(link: SigningLink): boolean {
  const opt = [link.lastSentAt, link.openedAt, link.submittedAt].filter((v) => v !== null);
  return (
    [link.expiresAt, link.createdAt, ...opt].some((v) => Number.isNaN(parseSigningTime(v))) ||
    !isCount(link.attempts) ||
    !isCount(link.sentCount) ||
    !isCount(link.maxAttempts) ||
    link.maxAttempts < 1 ||
    !SECOND_FACTORS.has(link.secondFactor)
  );
}

/**
 * 시간 경과까지 반영한 상태. 행을 믿을 수 없으면 invalid_row,
 * 대기·열람인데 시도 수가 한도에 닿았으면 locked, 만료 시각이 지났으면(같은 시각 포함) expired.
 */
export function effectiveSigningLinkStatus(link: SigningLink, now: string): SigningLinkStatus | 'invalid_row' {
  const n = requireSigningNow(now);
  if (isBadRow(link)) return 'invalid_row';
  if (OPEN.has(link.status) && link.attempts >= link.maxAttempts) return 'locked';
  if (OPEN.has(link.status) && parseSigningTime(link.expiresAt) <= n) return 'expired';
  return link.status;
}

/** 대기·열람이 아닌 실효 상태를 거부 사유로 돌려준다. 열려 있으면 undefined. */
export function signingLinkBlock(link: SigningLink, now: string): SigningLinkReason | undefined {
  const s = effectiveSigningLinkStatus(link, now);
  if (s === 'pending' || s === 'opened') return undefined;
  return s;
}

export function planSigningLink(input: {
  id: string;
  claimId: string;
  roles: string[];
  tokenHash: string;
  createdBy: string;
  now: string;
  existing: SigningLink[];
  recipientPhoneLast4?: string | null;
  secondFactor?: SigningLinkSecondFactor;
  policy?: Partial<SigningLinkPolicy>;
}): SigningLinkResult {
  const n = requireSigningNow(input.now);
  const policy = { ...SIGNING_LINK_DEFAULTS, ...input.policy };
  const secondFactor = input.secondFactor ?? 'birth_date';
  const phone = input.recipientPhoneLast4 ?? null;

  if (input.roles.length === 0) return fail('no_roles');
  if (!input.roles.every((r) => (PARTY_ROLES as readonly string[]).includes(r))) return fail('unknown_role');
  if (new Set(input.roles).size !== input.roles.length) return fail('duplicate_role');
  if (secondFactor === 'birth_date+phone_last4' && !phone) return fail('phone_required');
  if (phone !== null && !/^\d{4}$/.test(phone)) return fail('bad_phone');
  const hasOpen = input.existing.some((l) => {
    if (l.claimId !== input.claimId) return false;
    const s = effectiveSigningLinkStatus(l, input.now);
    // 날짜를 읽을 수 없는 기존 행도 열린 것으로 보고 막는다.
    return s === 'pending' || s === 'opened' || s === 'invalid_row';
  });
  if (hasOpen) return fail('open_link_exists');

  return {
    ok: true,
    link: {
      id: input.id,
      claimId: input.claimId,
      tokenHash: input.tokenHash,
      roles: input.roles as SigningLinkPartyRole[],
      secondFactor,
      attempts: 0,
      maxAttempts: policy.maxAttempts,
      status: 'pending',
      recipientPhoneLast4: phone,
      sentCount: 1,
      lastSentAt: input.now,
      expiresAt: new Date(n + policy.ttlHours * HOUR).toISOString(),
      openedAt: null,
      submittedAt: null,
      createdBy: input.createdBy,
      createdAt: input.now,
    },
  };
}

/** 고객이 링크를 열었다. 대기 → 열람(처음 시각 기록), 열람은 그대로. */
export function openSigningLink(link: SigningLink, now: string): SigningLinkResult {
  const block = signingLinkBlock(link, now);
  if (block) return fail(block);
  if (link.status === 'opened') return { ok: true, link };
  return { ok: true, link: { ...link, status: 'opened', openedAt: now } };
}

/** 설계사가 링크를 회수한다. 대기·열람만. */
export function revokeSigningLink(link: SigningLink, now: string): SigningLinkResult {
  const block = signingLinkBlock(link, now);
  if (block) return fail(block);
  return { ok: true, link: { ...link, status: 'revoked' } };
}
