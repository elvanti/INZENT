import { describe, expect, it } from 'vitest';
import { USAGE_KINDS } from '../src/codes.js';
import {
  buildUsageRecord,
  faxDeliveredUsage,
  faxRefundUsage,
  mergeUsageRecords,
  messageUsage,
  ocrUsage,
  storageDailyUsage,
  usagePeriodOf,
  type UsageBuildResult,
} from '../src/usage/records.js';
import {
  aggregateUsage,
  checkSeatLimit,
  checkUsageLimits,
  draftUsageInvoice,
  resolveUsageLimits,
} from '../src/usage/aggregate.js';

const T = 'T1';
const rec = (r: UsageBuildResult) => {
  if (!r.ok) throw new Error(r.reason);
  return r.record;
};
describe('계량 행', () => {
  it('종류 6개', () => {
    expect(USAGE_KINDS).toEqual(['fax_page', 'sms', 'lms', 'alimtalk', 'storage_gb_day', 'ocr_page']);
  });
  it('period는 한국 시간 기준 월 1일', () => {
    expect(usagePeriodOf('2026-11-30T14:59:59Z')).toBe('2026-11-01');
    expect(usagePeriodOf('2026-11-30T15:00:00Z')).toBe('2026-12-01');
    expect(usagePeriodOf('2026-12-01T00:00')).toBe('2026-12-01');
  });
  it('정상 행', () => {
    const r = buildUsageRecord({ tenantId: T, kind: 'sms', qty: 1, unitCostKrw: 9.9, refType: 'message_dispatch', refId: 'd1', idempotencyKey: 'msg:d1', occurredAt: '2026-11-18T10:00' });
    expect(r).toEqual({
      ok: true,
      record: { tenantId: T, kind: 'sms', qty: 1, unitCostKrw: 9.9, refType: 'message_dispatch', refId: 'd1', period: '2026-11-01', idempotencyKey: 'msg:d1', occurredAt: '2026-11-18T01:00:00.000Z' },
    });
  });
  it('수량: 0·소수 4자리·범위 초과·NaN 거부, 음수(환불) 허용', () => {
    const b = (qty: number) => buildUsageRecord({ tenantId: T, kind: 'fax_page', qty, idempotencyKey: 'k', occurredAt: '2026-11-18T10:00' });
    for (const q of [0, 0.0001, 1e9, Number.NaN, Infinity]) expect(b(q), String(q)).toMatchObject({ ok: false, reason: 'bad_qty' });
    expect(b(-3).ok).toBe(true);
    expect(b(0.125).ok).toBe(true);
    expect(b(999999999.999).ok).toBe(true);
  });
  it('종류·멱등 키·원가·시각 오류', () => {
    const base = { tenantId: T, kind: 'sms' as const, qty: 1, idempotencyKey: 'k', occurredAt: '2026-11-18T10:00' };
    expect(buildUsageRecord({ ...base, kind: 'email' as never })).toMatchObject({ ok: false, reason: 'bad_kind' });
    expect(buildUsageRecord({ ...base, idempotencyKey: '  ' })).toMatchObject({ ok: false, reason: 'missing_key' });
    expect(buildUsageRecord({ ...base, unitCostKrw: 1.001 })).toMatchObject({ ok: false, reason: 'bad_cost' });
    expect(buildUsageRecord({ ...base, unitCostKrw: 1e8 })).toMatchObject({ ok: false, reason: 'bad_cost' });
    expect(buildUsageRecord({ ...base, occurredAt: 'x' })).toMatchObject({ ok: false, reason: 'bad_time' });
  });
  it('이벤트 생성기: 팩스 전달·환불·문자·저장·OCR', () => {
    const at = '2026-11-18T10:00';
    expect(faxDeliveredUsage({ tenantId: T, receiptNo: 'R-1', pages: 3, occurredAt: at })).toMatchObject({ ok: true, record: { kind: 'fax_page', qty: 3, idempotencyKey: 'fax:T1:R-1' } });
    expect(faxRefundUsage({ tenantId: T, receiptNo: 'R-1', pages: 3, occurredAt: at, deliveredAt: at })).toMatchObject({ ok: true, record: { qty: -3, idempotencyKey: 'fax-refund:T1:R-1' } });
    expect(faxDeliveredUsage({ tenantId: T, receiptNo: 'R-1', pages: 0, occurredAt: at })).toMatchObject({ ok: false, reason: 'bad_qty' });
    // D-034: 빈 접수번호는 거부(테넌트만 있는 키 'fax:T1:'로 다른 건과 섞이지 않게)
    expect(faxDeliveredUsage({ tenantId: T, receiptNo: '  ', pages: 1, occurredAt: at })).toMatchObject({ ok: false, reason: 'missing_key' });
    expect(faxRefundUsage({ tenantId: T, receiptNo: '', pages: 1, occurredAt: at, deliveredAt: at })).toMatchObject({ ok: false, reason: 'missing_key' });
    expect(messageUsage({ tenantId: T, channel: 'alimtalk', dispatchId: 'd9', occurredAt: at })).toMatchObject({ ok: true, record: { kind: 'alimtalk', qty: 1, idempotencyKey: 'msg:d9' } });
    expect(storageDailyUsage({ tenantId: T, date: '2026-11-18', bytes: 1_234_567_890 })).toMatchObject({ ok: true, record: { kind: 'storage_gb_day', qty: 1.235, idempotencyKey: 'storage:T1:2026-11-18', period: '2026-11-01' } });
    expect(storageDailyUsage({ tenantId: T, date: '2026-11-18', bytes: 0 })).toMatchObject({ ok: false, reason: 'zero' });
    expect(ocrUsage({ tenantId: T, jobId: 'o1', pages: 2, occurredAt: at })).toMatchObject({ ok: true, record: { kind: 'ocr_page', idempotencyKey: 'ocr:o1' } });
  });
});

describe('mergeUsageRecords (멱등)', () => {
  const at = '2026-11-18T10:00';
  const a = rec(faxDeliveredUsage({ tenantId: T, receiptNo: 'R-1', pages: 3, occurredAt: at }));
  it('같은 키 같은 내용은 건너뛰고, 다른 내용은 충돌', () => {
    const b = { ...a, qty: 4 };
    const r = mergeUsageRecords([a], [a, b, rec(messageUsage({ tenantId: T, channel: 'sms', dispatchId: 'd1', occurredAt: at }))]);
    expect(r.added.map((x) => x.idempotencyKey)).toEqual(['msg:d1']);
    expect(r.skipped).toBe(1);
    expect(r.conflicts.map((c) => c.idempotencyKey)).toEqual(['fax:T1:R-1']);
  });
  it('들어온 묶음 안의 중복도 한 번만', () => {
    const r = mergeUsageRecords([], [a, a]);
    expect(r.added).toHaveLength(1);
    expect(r.skipped).toBe(1);
  });
});

describe('aggregateUsage', () => {
  const at = '2026-11-18T10:00';
  const recs = [
    rec(buildUsageRecord({ tenantId: T, kind: 'storage_gb_day', qty: 0.1, unitCostKrw: 0.03, idempotencyKey: 's1', occurredAt: at })),
    rec(buildUsageRecord({ tenantId: T, kind: 'storage_gb_day', qty: 0.2, unitCostKrw: 0.03, idempotencyKey: 's2', occurredAt: at })),
    rec(faxDeliveredUsage({ tenantId: T, receiptNo: 'R1', pages: 10, occurredAt: at, unitCostKrw: 30 })),
    rec(faxRefundUsage({ tenantId: T, receiptNo: 'R1', pages: 4, occurredAt: at, deliveredAt: at, unitCostKrw: 30 })),
    rec(messageUsage({ tenantId: T, channel: 'sms', dispatchId: 'd1', occurredAt: at })),
    rec(messageUsage({ tenantId: 'T2', channel: 'sms', dispatchId: 'x', occurredAt: at })),
    rec(messageUsage({ tenantId: T, channel: 'sms', dispatchId: 'old', occurredAt: '2026-10-31T10:00' })),
  ];
  it('테넌트·월로 거르고 종류별 사용·환불·순사용량·원가(정수 연산, 0.1+0.2=0.3)', () => {
    const a = aggregateUsage(recs, { tenantId: T, period: '2026-11-01' });
    expect(a.byKind.storage_gb_day).toMatchObject({ used: 0.3, refunded: 0, net: 0.3 });
    expect(a.byKind.fax_page).toEqual({ used: 10, refunded: 4, net: 6, costKrw: 180, records: 2 });
    expect(a.byKind.sms).toMatchObject({ net: 1, costKrw: 0 });
    expect(a.uncostedCount).toBe(1);
    expect(a.byKind.lms).toEqual({ used: 0, refunded: 0, net: 0, costKrw: 0, records: 0 });
    expect(a.totalCostKrw).toBe(180);
  });
  it('period 형식 오류는 RangeError', () => {
    expect(() => aggregateUsage(recs, { tenantId: T, period: '2026-11' })).toThrow(RangeError);
  });
});

describe('한도·좌석·청구서 초안', () => {
  it('override가 plan.included보다 우선, 한도 없음은 무제한, 잘못된 값은 무시·보고', () => {
    const r = resolveUsageLimits({ fax_page: 300, sms: 100, ocr_page: -1 }, { fax_page: 500, lms: 'many' as never });
    expect(r.limits).toEqual({ fax_page: 500, sms: 100 });
    expect(r.invalid.sort()).toEqual(['lms', 'ocr_page']);
  });
  it('한도 점검: 남음·초과·80% 경고, 한도 없으면 limit null', () => {
    const net = { fax_page: 400, sms: 100, lms: 0, alimtalk: 3, storage_gb_day: 0, ocr_page: 0 };
    const c = checkUsageLimits(net, { fax_page: 500, sms: 100 });
    expect(c.fax_page).toEqual({ used: 400, limit: 500, remaining: 100, over: false, warn: true });
    expect(c.sms).toEqual({ used: 100, limit: 100, remaining: 0, over: false, warn: true });
    expect(c.alimtalk).toEqual({ used: 3, limit: null, remaining: null, over: false, warn: false });
    expect(checkUsageLimits({ ...net, sms: 101 }, { sms: 100 }).sms.over).toBe(true);
  });
  it('좌석: override 우선, 한도 없으면 무제한', () => {
    expect(checkSeatLimit(5, 5, null)).toEqual({ limit: 5, remaining: 0, over: false });
    expect(checkSeatLimit(6, 5, null)).toEqual({ limit: 5, remaining: 0, over: true });
    expect(checkSeatLimit(6, 5, 10)).toEqual({ limit: 10, remaining: 4, over: false });
    expect(checkSeatLimit(99, null, null)).toEqual({ limit: null, remaining: null, over: false });
  });
  it('청구서 초안: 월 요금 + 초과분 × 단가(원 반올림), 부가세 10% 원 미만 버림, 단가 없으면 0원', () => {
    const net = { fax_page: 320, sms: 10, lms: 0, alimtalk: 0, storage_gb_day: 12.345, ocr_page: 0 };
    const inv = draftUsageInvoice({ net, monthlyPriceKrw: 29_900, limits: { fax_page: 300, storage_gb_day: 10 }, overagePriceKrw: { fax_page: 50, storage_gb_day: 3 } });
    expect(inv.lines).toEqual([
      { kind: 'fax_page', included: 300, used: 320, overage: 20, amount: 1000 },
      { kind: 'storage_gb_day', included: 10, used: 12.345, overage: 2.345, amount: 7 },
    ]);
    expect(inv).toMatchObject({ subtotalKrw: 30_907, vatKrw: 3_090, totalKrw: 33_997 });
    const none = draftUsageInvoice({ net, monthlyPriceKrw: null, limits: {}, overagePriceKrw: {} });
    expect(none).toMatchObject({ lines: [], subtotalKrw: 0, vatKrw: 0, totalKrw: 0 });
  });
});

describe('리뷰 반영', () => {
  it('저장 멱등 키에 테넌트 포함(DB 키는 전역 유일)', () => {
    const a = rec(storageDailyUsage({ tenantId: 'A', date: '2026-11-18', bytes: 2e9 }));
    const b = rec(storageDailyUsage({ tenantId: 'B', date: '2026-11-18', bytes: 2e9 }));
    expect(a.idempotencyKey).toBe('storage:A:2026-11-18');
    expect(mergeUsageRecords([a], [b]).added).toHaveLength(1);
  });
  it('잘못된 덮어쓰기 값은 요금제 한도를 지우지 않고 invalid로만 보고', () => {
    expect(resolveUsageLimits({ fax_page: 300 }, { fax_page: '500' as never })).toEqual({ limits: { fax_page: 300 }, invalid: ['fax_page'] });
    expect(resolveUsageLimits({ fax_page: 300 }, { fax_page: -1 })).toEqual({ limits: { fax_page: 300 }, invalid: ['fax_page'] });
  });
  it('한도 없음 = 무제한은 청구서에서도 같음(초과 없음)', () => {
    const net = { fax_page: 50, sms: 0, lms: 0, alimtalk: 0, storage_gb_day: 0, ocr_page: 0 };
    expect(draftUsageInvoice({ net, monthlyPriceKrw: 0, limits: {}, overagePriceKrw: { fax_page: 50 } }).lines).toEqual([]);
  });
  it('발생 시각은 오프셋 있는 UTC ISO로 정규화', () => {
    expect(rec(messageUsage({ tenantId: T, channel: 'sms', dispatchId: 'z', occurredAt: '2026-11-30T20:00' })).occurredAt).toBe('2026-11-30T11:00:00.000Z');
    expect(rec(storageDailyUsage({ tenantId: T, date: '2026-12-01', bytes: 2e9 })).occurredAt).toBe('2026-11-30T15:00:00.000Z');
  });
  it('환불은 원래 전달 월에 잡히고, 전달 없거나 장수를 넘는 환불은 거부', () => {
    const d = rec(faxDeliveredUsage({ tenantId: T, receiptNo: 'R9', pages: 5, occurredAt: '2026-11-30T10:00' }));
    const r = rec(faxRefundUsage({ tenantId: T, receiptNo: 'R9', pages: 5, occurredAt: '2026-12-02T10:00', deliveredAt: '2026-11-30T10:00' }));
    expect(r.period).toBe('2026-11-01');
    expect(mergeUsageRecords([d], [r]).added).toHaveLength(1);
    const orphan = mergeUsageRecords([], [r]);
    expect(orphan.added).toEqual([]);
    expect(orphan.conflicts[0]).toMatchObject({ idempotencyKey: 'fax-refund:T1:R9', reason: 'orphan_refund' });
    // D-034: 벤더 계정을 공유해 접수번호가 겹쳐도 다른 테넌트의 전달 행으로 환불되지 않는다
    const other = rec(faxDeliveredUsage({ tenantId: 'T2', receiptNo: 'R9', pages: 5, occurredAt: '2026-11-30T10:00' }));
    expect(mergeUsageRecords([other], [r]).conflicts[0]).toMatchObject({ reason: 'orphan_refund' });
    expect(mergeUsageRecords([other], [d]).added).toHaveLength(1);
    const tooMany = rec(faxRefundUsage({ tenantId: T, receiptNo: 'R9', pages: 6, occurredAt: '2026-12-02T10:00', deliveredAt: '2026-11-30T10:00' }));
    expect(mergeUsageRecords([d], [tooMany]).conflicts[0]).toMatchObject({ reason: 'orphan_refund' });
  });
});
