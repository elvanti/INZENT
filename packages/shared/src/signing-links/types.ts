// 비대면 서명 링크(F16) 엔진의 데이터 모양.
// 근거: plan/schema.md app.signature_request, §5-2 sigreq 전이, plan/scope-draft.md F16.
import type { PARTY_ROLES, SIGREQ_STATUSES } from '../codes.js';

export type SigningLinkStatus = (typeof SIGREQ_STATUSES)[number];
export type SigningLinkPartyRole = (typeof PARTY_ROLES)[number];

export const SIGNING_LINK_STATUS_LABELS: Record<SigningLinkStatus, string> = {
  pending: '발송됨',
  opened: '고객 열람',
  submitted: '제출 완료',
  expired: '만료',
  revoked: '회수',
  locked: '잠김',
};

/** 2차 확인 방식. 기본은 생년월일만, 휴대폰 뒷4자리 병행은 선택. */
export type SigningLinkSecondFactor = 'birth_date' | 'birth_date+phone_last4';

/** app.signature_request 한 행. tokenHash는 sha256(토큰) hex. 토큰 원문은 저장하지 않는다. */
export interface SigningLink {
  id: string;
  claimId: string;
  tokenHash: string;
  roles: SigningLinkPartyRole[];
  secondFactor: SigningLinkSecondFactor;
  attempts: number;
  maxAttempts: number;
  status: SigningLinkStatus;
  recipientPhoneLast4: string | null;
  sentCount: number;
  lastSentAt: string | null;
  expiresAt: string;
  openedAt: string | null;
  submittedAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface SigningLinkPolicy {
  /** 링크 유효 시간. 기본 72시간 [제안] */
  ttlHours: number;
  /** 2차 확인 허용 횟수. 다 쓰면 영구 잠김 */
  maxAttempts: number;
  /** 한 링크의 최대 발송 횟수(첫 발송 포함) */
  maxSends: number;
  /** 재발송 최소 간격(초) */
  resendCooldownSeconds: number;
}

export const SIGNING_LINK_DEFAULTS: SigningLinkPolicy = {
  ttlHours: 72,
  maxAttempts: 5,
  maxSends: 5,
  resendCooldownSeconds: 60,
};

export type SigningLinkReason =
  | 'no_roles'
  | 'unknown_role'
  | 'duplicate_role'
  | 'open_link_exists'
  | 'phone_required'
  | 'bad_phone'
  | 'expired'
  | 'revoked'
  | 'locked'
  | 'submitted'
  | 'invalid_row'
  | 'not_opened'
  | 'not_verified'
  | 'send_limit'
  | 'cooldown'
  | 'mismatch'
  | 'malformed';

export type SigningLinkResult = { ok: true; link: SigningLink } | { ok: false; reason: SigningLinkReason };
