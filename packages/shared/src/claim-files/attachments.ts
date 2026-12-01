// 청구 첨부(F11) 규칙. 근거: plan/schema.md app.claim_attachment(합계 50장 트리거, (claim_id, page_order) 유일),
// 템플릿 attachments.maxPages(≤ 50).
import { requireKstTime } from '../time/kst.js';

export const CLAIM_ATTACHMENT_MAX_PAGES = 50;
export const CLAIM_ATTACHMENT_KINDS = ['document', 'fax_memo', 'id_card'] as const;
export const CLAIM_ATTACHMENT_IMAGE_MODES = ['original', 'scan'] as const;
export type ClaimAttachmentKind = (typeof CLAIM_ATTACHMENT_KINDS)[number];
export type ClaimAttachmentImageMode = (typeof CLAIM_ATTACHMENT_IMAGE_MODES)[number];

export const CLAIM_ATTACHMENT_KIND_LABELS: Record<ClaimAttachmentKind, string> = {
  document: '서류',
  fax_memo: '팩스 메모',
  id_card: '신분증',
};

/** app.claim_attachment 한 행. */
export interface ClaimAttachment {
  id: string;
  claimId: string;
  fileId: string;
  kind: ClaimAttachmentKind;
  pageOrder: number;
  imageMode: ClaimAttachmentImageMode;
  pageCount: number;
  uploadedBy: 'planner' | 'customer';
  createdAt: string;
  deletedAt: string | null;
}

export interface ClaimAttachmentIssue {
  code: 'bad_page_count' | 'bad_order' | 'duplicate_order' | 'bad_kind' | 'over_limit';
  message: string;
  id?: string;
}

const isPageCount = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 1;
const isOrder = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 1;
const validKind = (a: { kind: unknown; imageMode: unknown }) =>
  (CLAIM_ATTACHMENT_KINDS as readonly unknown[]).includes(a.kind) &&
  (CLAIM_ATTACHMENT_IMAGE_MODES as readonly unknown[]).includes(a.imageMode);
const badRow = (r: ClaimAttachment) => !isPageCount(r.pageCount) || !isOrder(r.pageOrder) || !validKind(r);
const active = (rows: ClaimAttachment[]) =>
  rows.filter((r) => r.deletedAt === null || r.deletedAt === undefined).sort((a, b) => a.pageOrder - b.pageOrder);
const pagesOf = (rows: ClaimAttachment[]) => rows.reduce((n, r) => n + (isPageCount(r.pageCount) ? r.pageCount : 0), 0);

/** 한도 = min(템플릿 maxPages, 50). 템플릿 값이 없거나 1 미만이면 50. */
export function claimAttachmentLimit(templateMaxPages?: number): number {
  if (!isPageCount(templateMaxPages)) return CLAIM_ATTACHMENT_MAX_PAGES;
  return Math.min(templateMaxPages!, CLAIM_ATTACHMENT_MAX_PAGES);
}

export function summarizeClaimAttachments(
  rows: ClaimAttachment[],
  maxPages?: number,
): { items: ClaimAttachment[]; totalPages: number; remaining: number; limit: number; issues: ClaimAttachmentIssue[] } {
  const limit = claimAttachmentLimit(maxPages);
  const items = active(rows);
  const issues: ClaimAttachmentIssue[] = [];
  const seen = new Set<number>();
  for (const r of items) {
    if (!isPageCount(r.pageCount))
      issues.push({ code: 'bad_page_count', id: r.id, message: '장수는 1 이상 정수여야 합니다.' });
    if (!isOrder(r.pageOrder))
      issues.push({ code: 'bad_order', id: r.id, message: '순서 번호는 1 이상 정수여야 합니다.' });
    if (!validKind(r)) issues.push({ code: 'bad_kind', id: r.id, message: '알 수 없는 첨부 종류·이미지 방식입니다.' });
    if (seen.has(r.pageOrder))
      issues.push({ code: 'duplicate_order', id: r.id, message: '같은 순서 번호가 두 번 있습니다.' });
    seen.add(r.pageOrder);
  }
  const totalPages = pagesOf(items);
  if (totalPages > limit)
    issues.push({ code: 'over_limit', message: `첨부는 합계 ${limit}장까지입니다(지금 ${totalPages}장).` });
  // 깨진 행이 있으면 실제 장수를 알 수 없으므로 남은 장수는 0으로 본다(막는 쪽).
  const remaining = items.some(badRow) ? 0 : Math.max(0, limit - totalPages);
  return { items, totalPages, remaining, limit, issues };
}

export type ClaimAttachmentAddResult =
  | { ok: true; added: ClaimAttachment[] }
  | { ok: false; reason: 'empty' | 'bad_page_count' | 'bad_kind' | 'bad_ids' | 'bad_rows' }
  | { ok: false; reason: 'over_limit'; fits: number };

/** 여러 첨부를 한 번에 붙인다. 한도를 넘으면 전부 거부(fits = 더 들어갈 수 있는 장수). */
export function planClaimAttachmentAdd(
  rows: ClaimAttachment[],
  items: Pick<ClaimAttachment, 'fileId' | 'kind' | 'imageMode' | 'pageCount' | 'uploadedBy'>[],
  opts: { claimId: string; now: string; ids: string[]; maxPages?: number },
): ClaimAttachmentAddResult {
  requireKstTime(opts.now);
  if (items.length === 0) return { ok: false, reason: 'empty' };
  const taken = new Set(rows.map((r) => r.id));
  if (
    opts.ids.length !== items.length ||
    new Set(opts.ids).size !== opts.ids.length ||
    opts.ids.some((id) => !id || taken.has(id))
  ) {
    return { ok: false, reason: 'bad_ids' };
  }
  if (!items.every((i) => isPageCount(i.pageCount))) return { ok: false, reason: 'bad_page_count' };
  if (!items.every(validKind)) return { ok: false, reason: 'bad_kind' };
  const current = active(rows);
  // 장수·순서를 믿을 수 없는 행이 있으면 합계를 알 수 없으므로 막는다.
  if (current.some(badRow)) return { ok: false, reason: 'bad_rows' };
  const limit = claimAttachmentLimit(opts.maxPages);
  const used = pagesOf(current);
  const adding = items.reduce((n, i) => n + i.pageCount, 0);
  if (used + adding > limit) return { ok: false, reason: 'over_limit', fits: Math.max(0, limit - used) };
  const start = current.reduce((m, r) => Math.max(m, r.pageOrder), 0);
  return {
    ok: true,
    added: items.map((i, k) => ({
      ...i,
      id: opts.ids[k]!,
      claimId: opts.claimId,
      pageOrder: start + k + 1,
      createdAt: opts.now,
      deletedAt: null,
    })),
  };
}

type RowsResult = { ok: true; rows: ClaimAttachment[] } | { ok: false; reason: 'bad_order' | 'not_found' | 'bad_kind' };

/** order 순서로 1..n 번호를 매기고, 남은 행(순서대로) → 삭제된 행 순으로 돌려준다. */
const renumber = (rows: ClaimAttachment[], order: string[]): ClaimAttachment[] => {
  const live = order.map((id, i) => ({ ...rows.find((r) => r.id === id)!, pageOrder: i + 1 }));
  return [...live, ...rows.filter((r) => !order.includes(r.id))];
};

/** 남은 첨부 전부를 새 순서로. 빠지거나 겹치거나 모르는(삭제된) ID가 있으면 거부. */
export function reorderClaimAttachments(rows: ClaimAttachment[], orderedIds: string[]): RowsResult {
  const ids = active(rows).map((r) => r.id);
  const same =
    orderedIds.length === ids.length &&
    new Set(orderedIds).size === orderedIds.length &&
    orderedIds.every((id) => ids.includes(id));
  if (!same) return { ok: false, reason: 'bad_order' };
  return { ok: true, rows: renumber(rows, orderedIds) };
}

/** soft delete 후 남은 첨부를 1..n으로 다시 번호. */
export function removeClaimAttachment(rows: ClaimAttachment[], id: string, now: string): RowsResult {
  requireKstTime(now);
  const live = active(rows);
  if (!live.some((r) => r.id === id)) return { ok: false, reason: 'not_found' };
  const deleted = rows.map((r) => (r.id === id ? { ...r, deletedAt: now } : r));
  return {
    ok: true,
    rows: renumber(
      deleted,
      live.filter((r) => r.id !== id).map((r) => r.id),
    ),
  };
}

export function setClaimAttachmentImageMode(
  rows: ClaimAttachment[],
  id: string,
  mode: ClaimAttachmentImageMode,
): RowsResult {
  if (!(CLAIM_ATTACHMENT_IMAGE_MODES as readonly string[]).includes(mode)) return { ok: false, reason: 'bad_kind' };
  if (!active(rows).some((r) => r.id === id)) return { ok: false, reason: 'not_found' };
  return { ok: true, rows: rows.map((r) => (r.id === id ? { ...r, imageMode: mode } : r)) };
}
