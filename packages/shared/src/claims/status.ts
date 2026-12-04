// 청구·대상 상태 전이. plan/schema.md §5-1·§5-2 의 전이 표를 그대로 옮겼다.
// DB 는 트리거(app.enforce_claim_transition, ref.claim_status_transition)가 최종 강제한다. 이 표는 화면·API 사전 검사와
// ref 테이블 시드의 원본으로 쓰도록 같은 내용을 유지한다.
import type {
  ClaimActorKind,
  ClaimRecord,
  ClaimStatus,
  ClaimStatusHistory,
  ClaimTarget,
  ClaimTargetStatus,
} from './types.js';

export interface ClaimTransitionRule {
  from: ClaimStatus;
  to: ClaimStatus;
  /** 문서 생성 경로(bz_crypto)만 할 수 있는 전이. */
  cryptoOnly: boolean;
  /** 화면·이력에 쓰는 사유 기본값. */
  action: string;
}

const rule = (from: ClaimStatus, to: ClaimStatus, action: string, cryptoOnly = false): ClaimTransitionRule => ({
  from,
  to,
  action,
  cryptoOnly,
});

/** ref.claim_status_transition 시드와 같은 내용. */
export const CLAIM_TRANSITIONS: readonly ClaimTransitionRule[] = [
  rule('draft', 'signed', '대면 서명 완료'),
  rule('draft', 'awaiting_signature', '비대면 링크 발급'),
  rule('awaiting_signature', 'signed', '고객 제출'),
  rule('awaiting_signature', 'draft', '링크 취소·수정'),
  rule('signed', 'draft', '수정(서명 무효화)'),
  rule('signed', 'document_ready', '문서 생성·업로드', true),
  rule('document_ready', 'draft', '수정(문서 무효화)'),
  rule('document_ready', 'sending', '전송 시작'),
  rule('sending', 'sent', '전송 완료'),
  rule('sending', 'partially_failed', '일부 실패'),
  rule('sending', 'failed', '전송 실패'),
  rule('sending', 'canceled', '예약 전량 취소'),
  rule('partially_failed', 'sending', '재시도'),
  rule('failed', 'sending', '재시도'),
  rule('draft', 'canceled', '청구 취소'),
  rule('awaiting_signature', 'canceled', '청구 취소'),
  rule('signed', 'canceled', '청구 취소'),
];

/** 더 바꿀 수 없는 상태(메모·지급액만 수정). */
export const CLAIM_TERMINAL_STATUSES: readonly ClaimStatus[] = ['sent', 'canceled'];

export function findClaimTransition(from: ClaimStatus, to: ClaimStatus): ClaimTransitionRule | null {
  return CLAIM_TRANSITIONS.find((r) => r.from === from && r.to === to) ?? null;
}

/** 이 상태에서 갈 수 있는 상태. actorKind 가 planner 면 crypto 전용 전이는 뺀다. */
export function nextClaimStatuses(from: ClaimStatus, actorKind: ClaimActorKind = 'planner'): ClaimStatus[] {
  return CLAIM_TRANSITIONS.filter((r) => r.from === from && (actorKind === 'crypto' || !r.cryptoOnly)).map((r) => r.to);
}

export type ClaimTransitionError = 'same_status' | 'illegal_transition' | 'crypto_only' | 'deleted';

export type ClaimTransitionResult =
  { ok: true; claim: ClaimRecord; history: ClaimStatusHistory } | { ok: false; error: ClaimTransitionError };

export interface ClaimTransitionContext {
  actorUserId: string | null;
  actorKind?: ClaimActorKind | undefined;
  /** 지금 시각(ISO). */
  at: string;
  reason?: string | undefined;
}

/**
 * 상태를 바꾼 새 레코드와 이력 한 줄. 원본은 바꾸지 않는다.
 * - sending 으로 처음 갈 때 submittedAt, sent 로 갈 때 completedAt 을 채운다.
 * - 버전을 1 올린다(낙관적 잠금용).
 */
export function transitionClaim(
  claim: ClaimRecord,
  to: ClaimStatus,
  ctx: ClaimTransitionContext,
): ClaimTransitionResult {
  if (claim.deletedAt !== null) return { ok: false, error: 'deleted' };
  if (claim.status === to) return { ok: false, error: 'same_status' };
  const r = findClaimTransition(claim.status, to);
  if (!r) return { ok: false, error: 'illegal_transition' };
  const actorKind = ctx.actorKind ?? 'planner';
  if (r.cryptoOnly && actorKind !== 'crypto') return { ok: false, error: 'crypto_only' };
  const next: ClaimRecord = {
    ...claim,
    status: to,
    submittedAt: to === 'sending' && claim.submittedAt === null ? ctx.at : claim.submittedAt,
    completedAt: to === 'sent' ? ctx.at : claim.completedAt,
    updatedAt: ctx.at,
    version: claim.version + 1,
  };
  return {
    ok: true,
    claim: next,
    history: {
      claimId: claim.id,
      fromStatus: claim.status,
      toStatus: to,
      actorUserId: ctx.actorUserId,
      actorKind,
      reason: ctx.reason ?? r.action,
      at: ctx.at,
    },
  };
}

// ---- 대상(보험사별) 상태 ----

/** §5-2 target 전이. */
export const CLAIM_TARGET_TRANSITIONS: readonly (readonly [ClaimTargetStatus, ClaimTargetStatus])[] = [
  ['pending', 'document_ready'],
  ['document_ready', 'queued'],
  ['queued', 'sending'],
  ['sending', 'delivered'],
  ['sending', 'failed'],
  ['queued', 'canceled'],
  // 팩스 업체가 접수를 거절(받지 않음이 확실, 0047)
  ['queued', 'failed'],
  ['failed', 'queued'],
];

export function canTransitionTarget(from: ClaimTargetStatus, to: ClaimTargetStatus): boolean {
  return CLAIM_TARGET_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/**
 * 전송이 시작된 청구의 상태를 대상 상태로 집계(§5-1 하단). 아직 끝나지 않았으면 'sending'.
 * - 대기·예약·전송 중인 대상이 하나라도 있으면 sending
 * - 취소를 뺀 대상이 모두 delivered → sent, 모두 failed → failed, 섞이면 partially_failed
 * - 모두 취소 → canceled
 */
export function aggregateClaimStatus(targets: readonly Pick<ClaimTarget, 'status'>[]): ClaimStatus {
  const live = targets.filter((t) => t.status !== 'canceled');
  if (live.length === 0) return 'canceled';
  if (live.some((t) => t.status !== 'delivered' && t.status !== 'failed')) return 'sending';
  const failed = live.filter((t) => t.status === 'failed').length;
  if (failed === 0) return 'sent';
  return failed === live.length ? 'failed' : 'partially_failed';
}
