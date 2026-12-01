// 일괄 전송(A08): step-up 한 번으로 여러 건을 보낸다. 고른 청구 중 보낼 수 있는 것과 못 보내는 이유를 가른다.
// 실제 문서 생성·전송은 브라우저·전달 포트가 한다. 이 함수는 사전 점검만 한다.
import { canSendClaim, type ClaimViewer } from './access.js';
import type { ClaimRecord } from './types.js';

/** 한 번에 보낼 수 있는 최대 건수. step-up 5분 안에 처리할 양. [제안] */
export const CLAIM_BULK_MAX = 20;

export type ClaimBulkSkipReason = 'deleted' | 'no_permission' | 'not_ready' | 'no_target' | 'over_limit';

export const CLAIM_BULK_SKIP_LABELS: Record<ClaimBulkSkipReason, string> = {
  deleted: '삭제된 청구',
  no_permission: '보낼 권한 없음(담당 설계사만)',
  not_ready: '보낼 수 있는 상태가 아님',
  no_target: '보낼 보험사가 없음',
  over_limit: `한 번에 ${CLAIM_BULK_MAX}건까지`,
};

export interface ClaimBulkPlan<T extends ClaimRecord> {
  /** 새로 보내는 건(document_ready). */
  send: T[];
  /** 다시 보내는 건(failed·partially_failed 의 실패 대상만). */
  retry: T[];
  skipped: { claim: T; reason: ClaimBulkSkipReason }[];
  /** 보낼 보험사 수(재시도는 실패한 대상만 센다). */
  targetCount: number;
}

/** 고른 순서를 지킨다. 상한을 넘는 건은 over_limit 으로 뺀다. */
export function planBulkSend<T extends ClaimRecord>(
  viewer: ClaimViewer,
  selected: readonly T[],
  max: number = CLAIM_BULK_MAX,
): ClaimBulkPlan<T> {
  const plan: ClaimBulkPlan<T> = { send: [], retry: [], skipped: [], targetCount: 0 };
  for (const c of selected) {
    const skip = (reason: ClaimBulkSkipReason) => plan.skipped.push({ claim: c, reason });
    if (c.deletedAt !== null) skip('deleted');
    else if (!canSendClaim(viewer, c)) skip('no_permission');
    else if (c.status === 'document_ready') {
      const n = c.targets.filter((t) => t.status !== 'canceled').length;
      if (n === 0) skip('no_target');
      else if (plan.send.length + plan.retry.length >= max) skip('over_limit');
      else {
        plan.send.push(c);
        plan.targetCount += n;
      }
    } else if (c.status === 'failed' || c.status === 'partially_failed') {
      const n = c.targets.filter((t) => t.status === 'failed').length;
      if (n === 0) skip('no_target');
      else if (plan.send.length + plan.retry.length >= max) skip('over_limit');
      else {
        plan.retry.push(c);
        plan.targetCount += n;
      }
    } else skip('not_ready');
  }
  return plan;
}
