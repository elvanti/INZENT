// 월 집계·한도·좌석·청구서 초안(S04). 근거: plan/schema.md §3-8 ref.plan(included·overage_price_krw는 N6 미결로 비어 있음),
// subscription.limits_override(계약형 덮어쓰기), app.invoice.lines [{kind, included, used, overage, amount}].
// 소수 수량은 1/1000 정수로 계산해 부동소수 오차를 없앤다.
import { USAGE_KINDS } from '../codes.js';
import { usageQtyToMilli, type UsageKind, type UsageRecord } from './records.js';

export interface UsageKindTotal {
  used: number;
  refunded: number;
  net: number;
  /** 원가 합계(원, 반올림). 원가 없는 행은 빠짐 */
  costKrw: number;
  records: number;
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])-01$/;
const fromMilli = (m: number) => m / 1000;

export function aggregateUsage(
  records: UsageRecord[],
  scope: { tenantId: string; period: string },
): { byKind: Record<UsageKind, UsageKindTotal>; totalCostKrw: number; uncostedCount: number } {
  if (!PERIOD_RE.test(scope.period)) throw new RangeError(`period는 'YYYY-MM-01' 형식: ${scope.period}`);
  const acc = Object.fromEntries(USAGE_KINDS.map((k) => [k, { used: 0, refunded: 0, cost: 0, records: 0 }])) as Record<
    UsageKind,
    { used: number; refunded: number; cost: number; records: number }
  >;
  let uncostedCount = 0;
  for (const r of records) {
    if (r.tenantId !== scope.tenantId || r.period !== scope.period || !acc[r.kind]) continue;
    const milli = usageQtyToMilli(r.qty);
    if (milli === null) continue;
    const a = acc[r.kind];
    a.records += 1;
    if (milli > 0) a.used += milli;
    else a.refunded += -milli;
    if (r.unitCostKrw === null) uncostedCount += 1;
    else a.cost += milli * Math.round(r.unitCostKrw * 100); // 단위: 1/100000 원
  }
  const byKind = Object.fromEntries(
    USAGE_KINDS.map((k) => {
      const a = acc[k];
      return [
        k,
        {
          used: fromMilli(a.used),
          refunded: fromMilli(a.refunded),
          net: fromMilli(a.used - a.refunded),
          costKrw: Math.round(a.cost / 100_000),
          records: a.records,
        },
      ];
    }),
  ) as Record<UsageKind, UsageKindTotal>;
  const totalCostKrw = USAGE_KINDS.reduce((n, k) => n + byKind[k].costKrw, 0);
  return { byKind, totalCostKrw, uncostedCount };
}

type Limits = Partial<Record<UsageKind, number>>;
const validLimit = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * plan.included 위에 subscription.limits_override를 덮는다. 0 이상 숫자가 아닌 값은 무시하고 invalid로 알린다.
 * 잘못된 덮어쓰기 값은 요금제 한도를 지우지 않는다(무제한으로 새지 않게).
 */
export function resolveUsageLimits(
  planIncluded: Record<string, unknown>,
  override: Record<string, unknown> | null,
): { limits: Limits; invalid: string[] } {
  const limits: Limits = {};
  const invalid: string[] = [];
  for (const src of [planIncluded, override ?? {}]) {
    for (const [k, v] of Object.entries(src)) {
      if (!(USAGE_KINDS as readonly string[]).includes(k)) continue;
      if (validLimit(v)) limits[k as UsageKind] = v as number;
      else invalid.push(k);
    }
  }
  return { limits, invalid: [...new Set(invalid)] };
}

export interface UsageLimitStatus {
  used: number;
  /** null = 한도 없음(무제한) */
  limit: number | null;
  remaining: number | null;
  over: boolean;
  /** 80% 이상 */
  warn: boolean;
}

export function checkUsageLimits(net: Record<UsageKind, number>, limits: Limits): Record<UsageKind, UsageLimitStatus> {
  return Object.fromEntries(
    USAGE_KINDS.map((k) => {
      const used = net[k] ?? 0;
      const limit = limits[k];
      if (limit === undefined) return [k, { used, limit: null, remaining: null, over: false, warn: false }];
      const usedM = Math.round(used * 1000);
      const limM = Math.round(limit * 1000);
      return [
        k,
        {
          used,
          limit,
          remaining: fromMilli(Math.max(0, limM - usedM)),
          over: usedM > limM,
          warn: usedM * 10 >= limM * 8,
        },
      ];
    }),
  ) as Record<UsageKind, UsageLimitStatus>;
}

/** 좌석(활성 구성원) 한도. override(계약형)가 있으면 우선, 둘 다 없으면 무제한. */
export function checkSeatLimit(
  activeSeats: number,
  planSeatLimit: number | null,
  overrideSeatLimit: number | null,
): { limit: number | null; remaining: number | null; over: boolean } {
  const limit = overrideSeatLimit ?? planSeatLimit;
  if (limit === null) return { limit: null, remaining: null, over: false };
  return { limit, remaining: Math.max(0, limit - activeSeats), over: activeSeats > limit };
}

export interface UsageInvoiceLine {
  kind: UsageKind;
  included: number;
  used: number;
  overage: number;
  amount: number;
}

/**
 * 청구서 초안(app.invoice 모양). 월 요금 + 초과분 × 초과 단가(원 반올림), 부가세 10% 원 미만 버림 [제안].
 * 사용량 과금(N6)이 결정되기 전에는 초과 단가가 비어 있으므로 초과 금액은 0이다.
 * 한도가 없는 종류는 무제한이므로 초과 단가가 있어도 줄을 만들지 않는다.
 */
export function draftUsageInvoice(input: {
  net: Record<UsageKind, number>;
  monthlyPriceKrw: number | null;
  limits: Limits;
  overagePriceKrw: Partial<Record<UsageKind, number>>;
}): { lines: UsageInvoiceLine[]; subtotalKrw: number; vatKrw: number; totalKrw: number } {
  const lines: UsageInvoiceLine[] = [];
  for (const k of USAGE_KINDS) {
    const price = input.overagePriceKrw[k];
    const included = input.limits[k];
    // 한도 없음 = 무제한(checkUsageLimits와 같은 규칙) → 초과 청구 없음
    if (!validLimit(price) || included === undefined) continue;
    const usedM = Math.round((input.net[k] ?? 0) * 1000);
    const overM = Math.max(0, usedM - Math.round(included * 1000));
    lines.push({
      kind: k,
      included,
      used: fromMilli(usedM),
      overage: fromMilli(overM),
      // 단가는 반올림하지 않고 곱한 뒤 줄 금액만 반올림한다(0.004원 같은 단가가 0 이 되지 않게)
      amount: Math.round((overM * price!) / 1000),
    });
  }
  const subtotalKrw = (input.monthlyPriceKrw ?? 0) + lines.reduce((n, l) => n + l.amount, 0);
  const vatKrw = Math.floor(subtotalKrw / 10);
  return { lines, subtotalKrw, vatKrw, totalKrw: subtotalKrw + vatKrw };
}
