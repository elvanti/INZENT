// 청구내역(F15): 탭·필터·검색·합계, 메모·지급액 수정, soft 삭제, 고객상세 청구 이력(A07).
import { CLAIM_MEMO_MAX, type ClaimRecord, type ClaimStatus } from './types.js';
import type { InsuranceLine } from '../templates/dsl.js';

/** 화면 탭(plan/schema.md §5-1 표). sending·canceled 는 '전체'에서만 보인다. */
export const CLAIM_TABS = ['all', 'drafting', 'untact', 'failed', 'completed'] as const;
export type ClaimTab = (typeof CLAIM_TABS)[number];

export const CLAIM_TAB_LABELS: Record<ClaimTab, string> = {
  all: '전체',
  drafting: '작성 중',
  untact: '비대면 대기',
  failed: '전송 실패',
  completed: '청구 완료',
};

const TAB_STATUSES: Record<Exclude<ClaimTab, 'all'>, readonly ClaimStatus[]> = {
  drafting: ['draft', 'signed', 'document_ready'],
  untact: ['awaiting_signature'],
  failed: ['failed', 'partially_failed'],
  completed: ['sent'],
};

/** 탭에 속하는 상태들(서버가 SQL 조건으로 쓴다 — claimTabOf 와 같은 표) */
export const claimTabStatuses = (tab: Exclude<ClaimTab, 'all'>): readonly ClaimStatus[] => TAB_STATUSES[tab];

export function claimTabOf(status: ClaimStatus): Exclude<ClaimTab, 'all'> | null {
  for (const [tab, statuses] of Object.entries(TAB_STATUSES) as [Exclude<ClaimTab, 'all'>, readonly ClaimStatus[]][]) {
    if (statuses.includes(status)) return tab;
  }
  return null;
}

export interface ClaimFilter {
  tab?: ClaimTab | undefined;
  /** 피보험자 이름 부분 일치, 청구번호(숫자) 일치, 보험사 이름 부분 일치. */
  query?: string | undefined;
  line?: InsuranceLine | undefined;
  insurerId?: number | undefined;
  /** 작성일(createdAt 앞 10자리) 포함 범위. */
  from?: string | undefined;
  to?: string | undefined;
  ownerUserId?: string | undefined;
}

/** 삭제하지 않은 청구 중 조건에 맞는 것을 최근 작성순(같으면 청구번호 큰 순)으로. */
export function filterClaims<T extends ClaimRecord>(list: readonly T[], f: ClaimFilter = {}): T[] {
  const q = (f.query ?? '').trim();
  const qNo = /^\d+$/.test(q) ? Number(q) : null;
  return list
    .filter((c) => c.deletedAt === null)
    .filter((c) => f.tab === undefined || f.tab === 'all' || claimTabOf(c.status) === f.tab)
    .filter((c) => f.line === undefined || c.line === f.line)
    .filter((c) => f.insurerId === undefined || c.targets.some((t) => t.insurerId === f.insurerId))
    .filter((c) => f.ownerUserId === undefined || c.ownerUserId === f.ownerUserId)
    .filter((c) => {
      const d = c.createdAt.slice(0, 10);
      return (f.from === undefined || d >= f.from) && (f.to === undefined || d <= f.to);
    })
    .filter(
      (c) =>
        q === '' ||
        c.insuredName.includes(q) ||
        (qNo !== null && c.claimNo === qNo) ||
        c.targets.some((t) => t.insurerName.includes(q)),
    )
    .sort((a, b) => (a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : b.claimNo - a.claimNo));
}

export interface ClaimSummary {
  /** 탭별 건수(삭제 제외). all 은 전체. */
  tabCounts: Record<ClaimTab, number>;
  /** 청구 완료 중 지급액을 적은 건수와 합계(원). */
  paidCount: number;
  paidTotalKrw: number;
  /** 청구 완료인데 지급액이 비어 있는 건수(지급 확인 필요). */
  unpaidSentCount: number;
}

export function summarizeClaims(list: readonly ClaimRecord[]): ClaimSummary {
  const tabCounts: Record<ClaimTab, number> = { all: 0, drafting: 0, untact: 0, failed: 0, completed: 0 };
  let paidCount = 0;
  let paidTotalKrw = 0;
  let unpaidSentCount = 0;
  for (const c of list) {
    if (c.deletedAt !== null) continue;
    tabCounts.all++;
    const tab = claimTabOf(c.status);
    if (tab) tabCounts[tab]++;
    if (c.status === 'sent') {
      if (c.paidAmountKrw === null) unpaidSentCount++;
      else {
        paidCount++;
        paidTotalKrw += c.paidAmountKrw;
      }
    }
  }
  return { tabCounts, paidCount, paidTotalKrw, unpaidSentCount };
}

/** 고객상세 청구 이력(A07): 이 고객이 피보험자인 청구, 최근순. */
export function customerClaimHistory<T extends ClaimRecord>(list: readonly T[], customerId: string): T[] {
  return filterClaims(list).filter((c) => c.insuredCustomerId === customerId);
}

// ---- 메모·지급액 ----

export interface ClaimNotePatch {
  memo?: string | undefined;
  /** 원. null 이면 지운다. */
  paidAmountKrw?: number | null | undefined;
  /** 'YYYY-MM-DD'. null 이면 지운다. */
  paidAt?: string | null | undefined;
}

export type ClaimNoteError = 'deleted' | 'memo_too_long' | 'invalid_amount' | 'invalid_date' | 'paid_before_sent';

/** 메모·지급액 규칙이 보는 열(서버 행·화면 응답이 그대로 쓸 수 있게 ClaimRecord의 일부) */
export type ClaimNoteFields = Pick<
  ClaimRecord,
  'status' | 'deletedAt' | 'memo' | 'paidAmountKrw' | 'paidAt' | 'updatedAt' | 'version'
>;

export type ClaimNoteResult<T extends ClaimNoteFields = ClaimRecord> =
  { ok: true; claim: T } | { ok: false; errors: ClaimNoteError[] };

const isDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/**
 * 메모·지급액·지급일 수정. 상태와 상관없이 메모는 고칠 수 있고(sent 종단에서도 허용, §5-1),
 * 지급액·지급일은 청구 완료(sent)·일부 실패(partially_failed)에서만 적는다. [제안]
 */
export function updateClaimNotes<T extends ClaimNoteFields>(
  claim: T,
  patch: ClaimNotePatch,
  at: string,
): ClaimNoteResult<T> {
  const errors: ClaimNoteError[] = [];
  if (claim.deletedAt !== null) return { ok: false, errors: ['deleted'] };
  const memo = patch.memo !== undefined ? patch.memo.trim() : claim.memo;
  if (memo.length > CLAIM_MEMO_MAX) errors.push('memo_too_long');
  const amount = patch.paidAmountKrw !== undefined ? patch.paidAmountKrw : claim.paidAmountKrw;
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0)) errors.push('invalid_amount');
  const paidAt = patch.paidAt !== undefined ? patch.paidAt : claim.paidAt;
  if (paidAt !== null && !isDate(paidAt)) errors.push('invalid_date');
  const touchesPaid = patch.paidAmountKrw !== undefined || patch.paidAt !== undefined;
  if (
    touchesPaid &&
    (amount !== null || paidAt !== null) &&
    claim.status !== 'sent' &&
    claim.status !== 'partially_failed'
  ) {
    errors.push('paid_before_sent');
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    claim: { ...claim, memo, paidAmountKrw: amount, paidAt, updatedAt: at, version: claim.version + 1 },
  };
}

/** 금액 입력 문자열('1,250,000', '125만', '1250000원') → 원. 못 읽으면 null. 빈 문자열은 undefined(지우지 않음 판단은 화면). */
export function parseClaimAmount(raw: string): number | null {
  const s = raw.replace(/[\s,원]/g, '');
  if (s === '') return null;
  const man = /^(\d+)만(\d*)$/.exec(s);
  if (man) return Number(man[1]) * 10_000 + (man[2] ? Number(man[2]) : 0);
  return /^\d+$/.test(s) ? Number(s) : null;
}

// ---- soft 삭제 ----

export type ClaimDeleteResult = { ok: true; claim: ClaimRecord } | { ok: false; error: 'sending' | 'already_deleted' };

/** soft 삭제(deleted_at). 전송 중에는 삭제할 수 없다(§5-1). */
export function softDeleteClaim(claim: ClaimRecord, at: string): ClaimDeleteResult {
  if (claim.deletedAt !== null) return { ok: false, error: 'already_deleted' };
  if (claim.status === 'sending') return { ok: false, error: 'sending' };
  return { ok: true, claim: { ...claim, deletedAt: at, updatedAt: at, version: claim.version + 1 } };
}
