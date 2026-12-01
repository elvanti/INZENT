// 사용량 계량 행(S04). 근거: plan/schema.md §3-8 app.usage_record(append-only, qty numeric(12,3) <> 0, 음수 = 환불,
// period = 해당 월 1일, idempotency_key 유일), §5 팩스 계량(멱등 키 fax:<tenant>:<vendor_receipt_no>, D-034).
import { USAGE_KINDS } from '../codes.js';
import { kstDate, parseKstTime } from '../time/kst.js';

export type UsageKind = (typeof USAGE_KINDS)[number];

export const USAGE_KIND_LABELS: Record<UsageKind, { label: string; unit: string }> = {
  fax_page: { label: '팩스', unit: '장' },
  sms: { label: '문자(SMS)', unit: '건' },
  lms: { label: '장문 문자(LMS)', unit: '건' },
  alimtalk: { label: '알림톡', unit: '건' },
  storage_gb_day: { label: '저장 용량', unit: 'GB·일' },
  ocr_page: { label: 'OCR', unit: '장' },
};

export interface UsageRecord {
  tenantId: string;
  kind: UsageKind;
  /** 소수 3자리까지. 음수 = 환불 */
  qty: number;
  /** 벤더 원가(원, 소수 2자리까지). 내부 분석용 */
  unitCostKrw: number | null;
  refType: string | null;
  refId: string | null;
  /** 'YYYY-MM-01'(한국 시간 기준 월) */
  period: string;
  idempotencyKey: string;
  occurredAt: string;
}

export type UsageReason = 'bad_kind' | 'bad_qty' | 'bad_cost' | 'missing_key' | 'bad_time' | 'zero';
export type UsageBuildResult = { ok: true; record: UsageRecord } | { ok: false; reason: UsageReason };

/** 수량 → 1/1000 정수. 소수 4자리 이상·범위(numeric(12,3)) 밖·0이면 null. */
export function usageQtyToMilli(qty: number): number | null {
  if (!Number.isFinite(qty)) return null;
  const milli = Math.round(qty * 1000);
  if (Math.abs(qty * 1000 - milli) > 1e-6 || milli === 0 || Math.abs(milli) > 999_999_999_999) return null;
  return milli;
}

function validCost(c: number): boolean {
  if (!Number.isFinite(c) || c < 0 || c >= 1e8) return false;
  return Math.abs(c * 100 - Math.round(c * 100)) <= 1e-6;
}

/** 발생 시각의 한국 시간 기준 월 1일. */
export function usagePeriodOf(occurredAt: string): string | null {
  const t = parseKstTime(occurredAt);
  return Number.isNaN(t) ? null : `${kstDate(t).slice(0, 7)}-01`;
}

export function buildUsageRecord(input: {
  tenantId: string;
  kind: UsageKind;
  qty: number;
  unitCostKrw?: number | null;
  refType?: string | null;
  refId?: string | null;
  idempotencyKey: string;
  occurredAt: string;
  /** period를 다른 시각으로 정할 때(환불은 원래 전달 시각 기준) */
  periodFrom?: string;
}): UsageBuildResult {
  if (!(USAGE_KINDS as readonly string[]).includes(input.kind)) return { ok: false, reason: 'bad_kind' };
  if (usageQtyToMilli(input.qty) === null) return { ok: false, reason: 'bad_qty' };
  const cost = input.unitCostKrw ?? null;
  if (cost !== null && !validCost(cost)) return { ok: false, reason: 'bad_cost' };
  const key = input.idempotencyKey?.trim();
  if (!key) return { ok: false, reason: 'missing_key' };
  const at = parseKstTime(input.occurredAt);
  const period = usagePeriodOf(input.periodFrom ?? input.occurredAt);
  if (Number.isNaN(at) || !period) return { ok: false, reason: 'bad_time' };
  return {
    ok: true,
    record: {
      tenantId: input.tenantId,
      kind: input.kind,
      qty: input.qty,
      unitCostKrw: cost,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
      period,
      idempotencyKey: key,
      // DB timestamptz에 그대로 넣어도 같은 순간이 되도록 오프셋 있는 UTC ISO로 정규화
      occurredAt: new Date(at).toISOString(),
    },
  };
}

/** 팩스 전달 확정(schema §5): 장수만큼, 멱등 키 fax:<tenant>:<접수번호>(D-034). */
export function faxDeliveredUsage(i: {
  tenantId: string;
  receiptNo: string;
  pages: number;
  occurredAt: string;
  unitCostKrw?: number | null;
}): UsageBuildResult {
  if (!Number.isSafeInteger(i.pages) || i.pages < 1) return { ok: false, reason: 'bad_qty' };
  const key = faxKey(i.tenantId, i.receiptNo);
  if (!key) return { ok: false, reason: 'missing_key' };
  return buildUsageRecord({
    ...i,
    kind: 'fax_page',
    qty: i.pages,
    refType: 'fax_transmission',
    refId: null,
    idempotencyKey: `fax:${key}`,
  });
}

/**
 * 팩스 멱등 키 본문 <tenant>:<접수번호>(D-034). 벤더 계정을 테넌트끼리 공유하면 접수번호가 겹칠 수 있어 테넌트를 넣는다.
 * 접수번호가 비면 null(테넌트만 있는 키로 다른 건과 섞이지 않게).
 */
function faxKey(tenantId: string, receiptNo: string): string | null {
  const no = receiptNo.trim();
  return no ? `${tenantId}:${no}` : null;
}

/**
 * 전송 실패 환불: 음수 행, 멱등 키 fax-refund:<tenant>:<접수번호>. period는 **원래 전달 시각(deliveredAt)** 기준이라
 * 11월 전달을 12월에 환불해도 11월에서 빠진다. 전달 행 없이 들어온 환불은 mergeUsageRecords가 거부한다.
 */
export function faxRefundUsage(i: {
  tenantId: string;
  receiptNo: string;
  pages: number;
  occurredAt: string;
  deliveredAt: string;
  unitCostKrw?: number | null;
}): UsageBuildResult {
  if (!Number.isSafeInteger(i.pages) || i.pages < 1) return { ok: false, reason: 'bad_qty' };
  const key = faxKey(i.tenantId, i.receiptNo);
  if (!key) return { ok: false, reason: 'missing_key' };
  return buildUsageRecord({
    tenantId: i.tenantId,
    kind: 'fax_page',
    qty: -i.pages,
    unitCostKrw: i.unitCostKrw,
    refType: 'fax_transmission',
    refId: null,
    idempotencyKey: `fax-refund:${key}`,
    occurredAt: i.occurredAt,
    periodFrom: i.deliveredAt,
  });
}

/** 문자·알림톡 발송 1건. */
export function messageUsage(i: {
  tenantId: string;
  channel: 'sms' | 'lms' | 'alimtalk';
  dispatchId: string;
  occurredAt: string;
  unitCostKrw?: number | null;
}): UsageBuildResult {
  // 빈 발송 id 는 키가 'msg:' 하나로 겹쳐 다른 발송이 건너뛰어지거나 충돌로 빠진다(팩스 빌더와 같이 거부)
  if (!i.dispatchId.trim()) return { ok: false, reason: 'missing_key' };
  return buildUsageRecord({
    tenantId: i.tenantId,
    kind: i.channel,
    qty: 1,
    unitCostKrw: i.unitCostKrw,
    refType: 'message_dispatch',
    refId: i.dispatchId,
    idempotencyKey: `msg:${i.dispatchId}`,
    occurredAt: i.occurredAt,
  });
}

/** 저장 용량 일 계량: 바이트 → GB(10^9)·일, 소수 3자리 반올림. 0이면 기록하지 않음(zero). 키에 테넌트 포함(DB 키는 전역 유일). */
export function storageDailyUsage(i: { tenantId: string; date: string; bytes: number }): UsageBuildResult {
  if (!Number.isSafeInteger(i.bytes) || i.bytes < 0) return { ok: false, reason: 'bad_qty' };
  const qty = Math.round(i.bytes / 1e6) / 1000;
  if (qty === 0) return { ok: false, reason: 'zero' };
  return buildUsageRecord({
    tenantId: i.tenantId,
    kind: 'storage_gb_day',
    qty,
    idempotencyKey: `storage:${i.tenantId}:${i.date}`,
    occurredAt: `${i.date}T00:00`,
  });
}

export function ocrUsage(i: {
  tenantId: string;
  jobId: string;
  pages: number;
  occurredAt: string;
  unitCostKrw?: number | null;
}): UsageBuildResult {
  if (!Number.isSafeInteger(i.pages) || i.pages < 1) return { ok: false, reason: 'bad_qty' };
  if (!i.jobId.trim()) return { ok: false, reason: 'missing_key' };
  return buildUsageRecord({
    tenantId: i.tenantId,
    kind: 'ocr_page',
    qty: i.pages,
    unitCostKrw: i.unitCostKrw,
    refType: 'ocr_job',
    refId: i.jobId,
    idempotencyKey: `ocr:${i.jobId}`,
    occurredAt: i.occurredAt,
  });
}

const sameEvent = (a: UsageRecord, b: UsageRecord) =>
  a.tenantId === b.tenantId &&
  a.kind === b.kind &&
  usageQtyToMilli(a.qty) === usageQtyToMilli(b.qty) &&
  a.unitCostKrw === b.unitCostKrw &&
  a.refType === b.refType &&
  a.refId === b.refId &&
  a.period === b.period;

export interface UsageMergeConflict {
  idempotencyKey: string;
  reason: 'different_content' | 'orphan_refund';
  existing: UsageRecord | null;
  incoming: UsageRecord;
}

/**
 * 멱등 병합. 같은 멱등 키 + 같은 내용이면 건너뛰고(재시도), 같은 키 + 다른 내용이면 충돌(저장하지 않음).
 * 팩스 환불(fax-refund:X)은 같은 테넌트의 전달 행(fax:X)이 있고 장수가 그 이하일 때만 받는다(orphan_refund).
 */
export function mergeUsageRecords(
  existing: UsageRecord[],
  incoming: UsageRecord[],
): { added: UsageRecord[]; skipped: number; conflicts: UsageMergeConflict[] } {
  const byKey = new Map(existing.map((r) => [r.idempotencyKey, r]));
  const added: UsageRecord[] = [];
  const conflicts: UsageMergeConflict[] = [];
  let skipped = 0;
  for (const r of incoming) {
    const prev = byKey.get(r.idempotencyKey);
    if (prev) {
      if (sameEvent(prev, r)) skipped += 1;
      else
        conflicts.push({ idempotencyKey: r.idempotencyKey, reason: 'different_content', existing: prev, incoming: r });
      continue;
    }
    if (r.idempotencyKey.startsWith('fax-refund:')) {
      const delivered = byKey.get(`fax:${r.idempotencyKey.slice('fax-refund:'.length)}`);
      // 환불은 원래 전달 달에 잡혀야 한다(다른 달로 들어오면 원래 달은 그대로, 환불 달은 음수가 된다)
      const ok =
        delivered &&
        delivered.tenantId === r.tenantId &&
        delivered.period === r.period &&
        (usageQtyToMilli(delivered.qty) ?? 0) >= -(usageQtyToMilli(r.qty) ?? 0);
      if (!ok) {
        conflicts.push({
          idempotencyKey: r.idempotencyKey,
          reason: 'orphan_refund',
          existing: delivered ?? null,
          incoming: r,
        });
        continue;
      }
    }
    byKey.set(r.idempotencyKey, r);
    added.push(r);
  }
  return { added, skipped, conflicts };
}
