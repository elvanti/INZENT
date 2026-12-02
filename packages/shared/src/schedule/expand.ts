// 기간 안의 일정 펼치기: 고객(생일·기념일·자동차/화재 만기·면책 종료) + 증권 만기 + 상담.
import { scheduleIsValidDate, scheduleResolveMaturity, scheduleYearlyDate } from './dates.js';
import {
  SCHEDULE_KINDS,
  SCHEDULE_KIND_LABELS,
  type ScheduleCustomer,
  type ScheduleDueDate,
  type ScheduleEvent,
  type ScheduleKind,
  type ScheduleSources,
  type ScheduleUnresolved,
} from './types.js';

export interface SchedulePeriod {
  /** 포함. 'YYYY-MM-DD' */
  from: string;
  /** 포함. 'YYYY-MM-DD' */
  to: string;
}

export interface ScheduleBuildOptions {
  /** 이 종류만. 비우면 전부. */
  kinds?: readonly ScheduleKind[] | undefined;
}

export interface ScheduleBuildResult {
  /** 날짜 → 종일 먼저, 시각 → 종류 순서 → 고객 이름 → id 순. */
  events: ScheduleEvent[];
  /** 날짜를 정하지 못한 항목(기간과 상관없이 모두). */
  unresolved: ScheduleUnresolved[];
}

/** 증권 상태가 이 값이거나 비어 있을 때만 만기 일정을 만든다(보장분석 PolicyStatus.ACTIVE). */
const ACTIVE_POLICY_STATUS = '유지';

const KIND_ORDER = new Map(SCHEDULE_KINDS.map((k, i) => [k, i]));

export function compareScheduleEvents(a: ScheduleEvent, b: ScheduleEvent): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const at = a.time ?? '';
  const bt = b.time ?? '';
  if (at !== bt) return at < bt ? -1 : 1;
  const ka = KIND_ORDER.get(a.kind) ?? 0;
  const kb = KIND_ORDER.get(b.kind) ?? 0;
  if (ka !== kb) return ka - kb;
  if (a.customerName !== b.customerName) return a.customerName < b.customerName ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const DUE_FIELDS = [
  ['car_insurance', 'carInsurance'],
  ['fire_insurance', 'fireInsurance'],
  ['disclaimer_end', 'disclaimerEnd'],
] as const satisfies readonly (readonly [ScheduleKind, keyof ScheduleCustomer])[];

/** 기간 안의 일정. 기간이 올바르지 않으면(from > to, 날짜 아님) 빈 목록. */
export function buildScheduleEvents(
  sources: ScheduleSources,
  period: SchedulePeriod,
  options: ScheduleBuildOptions = {},
): ScheduleBuildResult {
  const events: ScheduleEvent[] = [];
  const unresolved: ScheduleUnresolved[] = [];
  const validPeriod = scheduleIsValidDate(period.from) && scheduleIsValidDate(period.to) && period.from <= period.to;
  const kinds = options.kinds && options.kinds.length > 0 ? new Set(options.kinds) : null;
  const want = (k: ScheduleKind) => kinds === null || kinds.has(k);
  const inPeriod = (d: string) => validPeriod && d >= period.from && d <= period.to;
  const fromYear = Number(period.from.slice(0, 4));
  const toYear = Number(period.to.slice(0, 4));

  const base = (c: ScheduleCustomer) => ({
    tenantId: c.tenantId,
    ownerUserId: c.ownerUserId,
    customerId: c.id,
    customerName: c.name,
    phone: c.phone,
    time: null,
  });

  // 해마다 반복(생일·기념일): 기간이 걸친 해마다 한 번씩.
  const yearly = (month: number, day: number, make: (date: string, year: number) => ScheduleEvent) => {
    if (!validPeriod) return;
    for (let y = fromYear; y <= toYear; y++) {
      const date = scheduleYearlyDate(y, month, day);
      if (date && inPeriod(date)) events.push(make(date, y));
    }
  };

  const customers = new Map(sources.customers.map((c) => [c.id, c]));

  for (const c of sources.customers) {
    if (want('birthday') && c.birthDate !== null) {
      if (!scheduleIsValidDate(c.birthDate)) {
        unresolved.push({
          kind: 'birthday',
          sourceId: c.id,
          customerId: c.id,
          customerName: c.name,
          raw: c.birthDate,
          reason: 'invalid_date',
        });
      } else {
        const [by, bm, bd] = c.birthDate.split('-').map(Number) as [number, number, number];
        yearly(bm, bd, (date, y) => ({
          ...base(c),
          id: `birthday:${c.id}:${date}`,
          kind: 'birthday',
          date,
          title: y > by ? `생일(만 ${y - by}세)` : '생일',
          detail: '',
          memo: '',
          sourceId: c.id,
        }));
      }
    }

    if (want('anniversary')) {
      for (const a of c.anniversaries ?? []) {
        if (scheduleYearlyDate(2000, a.month, a.day) === null) {
          unresolved.push({
            kind: 'anniversary',
            sourceId: a.id,
            customerId: c.id,
            customerName: c.name,
            raw: `${a.month}/${a.day}`,
            reason: 'invalid_date',
          });
          continue;
        }
        yearly(a.month, a.day, (date) => ({
          ...base(c),
          id: `anniversary:${a.id}:${date}`,
          kind: 'anniversary',
          date,
          title: a.name.trim() || SCHEDULE_KIND_LABELS.anniversary,
          detail: '',
          memo: a.memo ?? '',
          sourceId: a.id,
        }));
      }
    }

    for (const [kind, field] of DUE_FIELDS) {
      const due = c[field] as ScheduleDueDate | null | undefined;
      if (!want(kind) || !due) continue;
      if (!scheduleIsValidDate(due.date)) {
        unresolved.push({
          kind,
          sourceId: c.id,
          customerId: c.id,
          customerName: c.name,
          raw: due.date,
          reason: 'invalid_date',
        });
        continue;
      }
      if (!inPeriod(due.date)) continue;
      events.push({
        ...base(c),
        id: `${kind}:${c.id}:${due.date}`,
        kind,
        date: due.date,
        title: SCHEDULE_KIND_LABELS[kind],
        detail: due.company?.trim() ?? '',
        memo: due.memo ?? '',
        sourceId: c.id,
      });
    }
  }

  if (want('policy_maturity')) {
    for (const p of sources.policies ?? []) {
      if (p.status !== undefined && p.status !== ACTIVE_POLICY_STATUS) continue;
      const c = customers.get(p.customerId);
      if (!c) {
        unresolved.push({
          kind: 'policy_maturity',
          sourceId: p.policyId,
          customerId: p.customerId,
          customerName: '',
          raw: p.endDate,
          reason: 'no_customer',
        });
        continue;
      }
      const r = scheduleResolveMaturity(p.endDate, c.birthDate);
      if (r.date === null) {
        unresolved.push({
          kind: 'policy_maturity',
          sourceId: p.policyId,
          customerId: c.id,
          customerName: c.name,
          raw: p.endDate,
          reason: r.reason,
        });
        continue;
      }
      if (!inPeriod(r.date)) continue;
      events.push({
        ...base(c),
        id: `policy_maturity:${p.policyId}:${r.date}`,
        kind: 'policy_maturity',
        date: r.date,
        title: `${p.productName.trim() || '보험'} 만기`,
        detail: scheduleIsValidDate(p.endDate.trim()) ? '' : p.endDate.trim(),
        memo: '',
        sourceId: p.policyId,
      });
    }
  }

  if (want('consultation')) {
    for (const s of sources.consultations ?? []) {
      if (s.status === 'canceled') continue;
      const date = s.at.slice(0, 10);
      // 전체가 'YYYY-MM-DDTHH:mm' 이고 시·분이 실제 시각이어야 한다(25:61·구분자 X 를 받지 않게)
      if (!scheduleIsValidDate(date) || !/^T([01]\d|2[0-3]):[0-5]\d$/.test(s.at.slice(10))) {
        unresolved.push({
          kind: 'consultation',
          sourceId: s.id,
          customerId: s.customerId,
          customerName: s.customerName,
          raw: s.at,
          reason: 'invalid_date',
        });
        continue;
      }
      if (!inPeriod(date)) continue;
      events.push({
        id: `consultation:${s.id}:${date}`,
        kind: 'consultation',
        date,
        time: s.at.slice(11, 16),
        tenantId: s.tenantId,
        ownerUserId: s.plannerUserId,
        customerId: s.customerId,
        customerName: s.customerName,
        phone: s.phone,
        title: s.stageLabel.trim() || SCHEDULE_KIND_LABELS.consultation,
        detail: '',
        memo: s.memo ?? '',
        sourceId: s.id,
        consultStatus: s.status,
      });
    }
  }

  events.sort(compareScheduleEvents);
  return { events, unresolved };
}

/** 'YYYY-MM-DD' → 그날 일정 목록. */
export function groupScheduleByDate(events: readonly ScheduleEvent[]): Map<string, ScheduleEvent[]> {
  const out = new Map<string, ScheduleEvent[]>();
  for (const e of events) {
    const list = out.get(e.date);
    if (list) list.push(e);
    else out.set(e.date, [e]);
  }
  return out;
}
