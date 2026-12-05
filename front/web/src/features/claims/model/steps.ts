import type { ClaimSummary } from './types';

export const CLAIM_STEPS = ['작성', '서명', '청구서', '보내기', '완료'] as const;

/** 상태 → 지금 단계 번호(0부터). 끝난 청구(sent)는 마지막, 취소는 단계 없음(null). */
export function claimStepOf(status: ClaimSummary['status']): number | null {
  switch (status) {
    case 'draft':
      return 0;
    case 'awaiting_signature':
      return 1;
    case 'signed':
      return 2;
    case 'document_ready':
    case 'sending':
    case 'failed':
    case 'partially_failed':
      return 3;
    case 'sent':
      return 4;
    case 'canceled':
      return null;
  }
}
