// 재청구(A03): 기존 청구를 복제한 새 작성 중 청구. 원본은 바꾸지 않는다(§5-1 "재청구는 새 claim(reclaim_of_id)").
import type { ClaimRecord, ClaimStatus } from './types.js';

/** 재청구할 수 있는 원본 상태. 청구 완료 뒤 추가 서류를 내는 경우가 대부분이다. 실패 건은 재시도로 처리한다. [제안] */
export const RECLAIMABLE_STATUSES: readonly ClaimStatus[] = ['sent', 'partially_failed'];

export interface ReclaimInput {
  newId: string;
  /** 테넌트 카운터에서 받은 새 번호. */
  claimNo: number;
  actorUserId: string;
  at: string;
}

export type ReclaimResult = { ok: true; claim: ClaimRecord } | { ok: false; error: 'deleted' | 'not_reclaimable' };

/**
 * 복제하는 것: 업권·템플릿·서명 방식·피보험자·사고 정보·비민감 템플릿 값·대상 보험사(순서 유지).
 * 비우는 것: 상태(draft)·대상 상태(pending)·메모·지급액·전송/완료 시각. 서명·첨부·문서는 새로 받는다.
 * 담당 설계사는 원본을 따른다(보조가 대리로 만들어도 원본 담당 설계사의 청구).
 */
export function prepareReclaim(original: ClaimRecord, input: ReclaimInput): ReclaimResult {
  if (original.deletedAt !== null) return { ok: false, error: 'deleted' };
  if (!RECLAIMABLE_STATUSES.includes(original.status)) return { ok: false, error: 'not_reclaimable' };
  return {
    ok: true,
    claim: {
      ...original,
      id: input.newId,
      claimNo: input.claimNo,
      createdByUserId: input.actorUserId,
      status: 'draft',
      source: 'reclaim',
      reclaimOfId: original.id,
      values: { ...original.values },
      targets: original.targets.map((t) => ({ ...t, status: 'pending' })),
      memo: '',
      paidAmountKrw: null,
      paidAt: null,
      submittedAt: null,
      completedAt: null,
      createdAt: input.at,
      updatedAt: input.at,
      deletedAt: null,
      version: 1,
    },
  };
}

/** 재청구로 이어진 청구들(원본 → 재청구 → …)을 오래된 순으로. 삭제한 건도 이력으로 남긴다. */
export function reclaimChain<T extends ClaimRecord>(list: readonly T[], claimId: string): T[] {
  const byId = new Map(list.map((c) => [c.id, c]));
  let root = byId.get(claimId);
  if (!root) return [];
  const seen = new Set<string>([root.id]);
  while (root.reclaimOfId !== null) {
    const parent = byId.get(root.reclaimOfId);
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    root = parent;
  }
  const out: T[] = [root];
  const queue = [root.id];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    const children = list
      .filter((c) => c.reclaimOfId === id && !out.includes(c))
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    for (const c of children) {
      out.push(c);
      queue.push(c.id);
    }
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.claimNo - b.claimNo));
}
