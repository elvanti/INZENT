// 보관기간 경과 파기 후보(S08). 근거: plan/schema.md app.claim.retention_until(기본 생성+3년 [법률·보안 검토]),
// app.file_object.retention_until·purged_at, "보관기간 경과 시 파기 잡이 hard delete + DEK 파기".
// 이 엔진은 무엇을 지워도 되는지만 정한다. 실제 삭제는 파기 잡(TASK-084).
import type { CLAIM_STATUSES } from '../codes.js';
import { kstDate, parseKstTime, requireKstTime } from '../time/kst.js';

export const RETENTION_DEFAULTS = Object.freeze({ claimYears: 3, tenantGraceDays: 30 });

/**
 * 끝난 청구 상태(허용 목록). 이 상태만 보관기간이 지나면 파기 후보다.
 * failed·partially_failed는 재시도(→ sending)가 가능하므로 끝난 것으로 보지 않는다(schema §5 전이).
 * 목록에 없는 상태(새 enum 값·잘못된 값)는 지우지 않고 보류한다.
 */
export const RETENTION_TERMINAL_STATUSES: readonly (typeof CLAIM_STATUSES)[number][] = Object.freeze([
  'sent',
  'canceled',
]);
const KNOWN_STATUSES: readonly string[] = [
  'draft',
  'awaiting_signature',
  'signed',
  'document_ready',
  'sending',
  'sent',
  'partially_failed',
  'failed',
  'canceled',
];

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isDate(s: unknown): s is string {
  const m = typeof s === 'string' ? DATE_RE.exec(s) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** 생성 시각의 한국 날짜 + N년(2월 29일은 평년 2월 28일). 읽을 수 없으면 null. */
export function claimRetentionUntil(createdAt: string, years: number = RETENTION_DEFAULTS.claimYears): string | null {
  const t = parseKstTime(createdAt);
  if (Number.isNaN(t) || !Number.isSafeInteger(years) || years < 0) return null;
  const [y, m, d] = kstDate(t).split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${String(y + years).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export interface RetentionClaim {
  id: string;
  status: (typeof CLAIM_STATUSES)[number];
  retentionUntil: string | null;
  deletedAt: string | null;
  purgedAt: string | null;
}

export interface RetentionFile {
  id: string;
  /** 연결된 청구(첨부·청구 문서). 없으면 독립 파일 */
  claimId: string | null;
  retentionUntil: string | null;
  purgedAt: string | null;
}

export type RetentionHoldReason = 'in_progress' | 'unknown_status' | 'bad_date' | 'claim_retained';

/**
 * 파기 후보. 보관 만료일 당일까지는 보관하고 **다음 날부터** 후보 [법률·보안 검토].
 * 진행 중 청구·날짜 오류는 보류, 파일은 연결된 청구가 남아 있으면 보류(청구보다 먼저 지우지 않음).
 * 보관일이 없는 행은 자동 파기 대상이 아니다.
 */
export function planRetentionPurge(input: { claims: RetentionClaim[]; files: RetentionFile[]; now: string }): {
  claims: { purge: string[]; held: { id: string; reason: RetentionHoldReason }[] };
  files: { purge: string[]; held: { id: string; reason: RetentionHoldReason }[] };
} {
  const today = kstDate(requireKstTime(input.now));
  const expired = (until: string) => until < today;

  const claimPurge: string[] = [];
  const claimHeld: { id: string; reason: RetentionHoldReason }[] = [];
  for (const c of input.claims) {
    if (c.purgedAt || c.retentionUntil === null) continue;
    if (!isDate(c.retentionUntil)) {
      claimHeld.push({ id: c.id, reason: 'bad_date' });
      continue;
    }
    if (!expired(c.retentionUntil)) continue;
    // 모르는 상태는 지운 청구여도 남긴다(문서의 규칙: 모르는 상태는 보류)
    if (!KNOWN_STATUSES.includes(c.status)) {
      claimHeld.push({ id: c.id, reason: 'unknown_status' });
      continue;
    }
    if (!c.deletedAt && !RETENTION_TERMINAL_STATUSES.includes(c.status)) {
      claimHeld.push({ id: c.id, reason: 'in_progress' });
      continue;
    }
    claimPurge.push(c.id);
  }

  const gone = new Set([...claimPurge, ...input.claims.filter((c) => c.purgedAt).map((c) => c.id)]);
  const filePurge: string[] = [];
  const fileHeld: { id: string; reason: RetentionHoldReason }[] = [];
  for (const f of input.files) {
    if (f.purgedAt || f.retentionUntil === null) continue;
    if (!isDate(f.retentionUntil)) {
      fileHeld.push({ id: f.id, reason: 'bad_date' });
      continue;
    }
    if (!expired(f.retentionUntil)) continue;
    if (f.claimId !== null && !gone.has(f.claimId)) {
      fileHeld.push({ id: f.id, reason: 'claim_retained' });
      continue;
    }
    filePurge.push(f.id);
  }
  return { claims: { purge: claimPurge, held: claimHeld }, files: { purge: filePurge, held: fileHeld } };
}
