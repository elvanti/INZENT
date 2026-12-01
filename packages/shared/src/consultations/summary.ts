// 상담현황: 상태 판정, 기간·단계 필터, 7단계 집계, 고객별 진행 단계, 시간 겹침 경고.
import {
  CONSULT_STAGES,
  PIPELINE_STAGES,
  type ConsultStage,
  type ConsultState,
  type Consultation,
  type LocalDate,
  type LocalDateTime,
} from './types.js';

/** 지금(now) 기준 상태. 문자열 비교로 충분하다('YYYY-MM-DDTHH:mm' 은 사전순 = 시간순). */
export function consultationState(c: Pick<Consultation, 'status' | 'at'>, now: LocalDateTime): ConsultState {
  if (c.status === 'done') return 'done';
  if (c.status === 'canceled') return 'canceled';
  return c.at < now ? 'overdue' : 'upcoming';
}

export interface ConsultationFilter {
  /** 포함. 'YYYY-MM-DD' */
  from?: LocalDate | undefined;
  /** 포함. 'YYYY-MM-DD' */
  to?: LocalDate | undefined;
  stage?: ConsultStage | undefined;
  state?: ConsultState | undefined;
  /** 고객 이름 부분 일치 또는 전화번호 숫자 부분 일치. */
  query?: string | undefined;
  plannerUserId?: string | undefined;
}

const dateOf = (at: LocalDateTime) => at.slice(0, 10);

/** 고객 구분 키. 등록 고객은 id, 가망 고객은 이름+전화(없으면 이름만). */
export function consultCustomerKey(c: Pick<Consultation, 'customerId' | 'customerName' | 'phone'>): string {
  return c.customerId !== null ? `id:${c.customerId}` : `name:${c.customerName}|${c.phone ?? ''}`;
}

export function inPeriod(c: Pick<Consultation, 'at'>, from?: LocalDate, to?: LocalDate): boolean {
  const d = dateOf(c.at);
  return (from === undefined || d >= from) && (to === undefined || d <= to);
}

/** 조건에 맞는 상담을 시각순(같으면 id 순)으로. */
export function filterConsultations<T extends Consultation>(
  list: readonly T[],
  f: ConsultationFilter,
  now: LocalDateTime,
): T[] {
  const q = (f.query ?? '').trim();
  const qDigits = q.replace(/\D/g, '');
  return list
    .filter((c) => inPeriod(c, f.from, f.to))
    .filter((c) => f.stage === undefined || c.stage === f.stage)
    .filter((c) => f.state === undefined || consultationState(c, now) === f.state)
    .filter((c) => f.plannerUserId === undefined || c.plannerUserId === f.plannerUserId)
    .filter(
      (c) =>
        q === '' ||
        c.customerName.includes(q) ||
        (qDigits.length >= 3 && qDigits === q.replace(/[\s-]/g, '') && (c.phone ?? '').includes(qDigits)),
    )
    .sort((a, b) => (a.at === b.at ? a.id.localeCompare(b.id) : a.at < b.at ? -1 : 1));
}

export interface StageCount {
  stage: ConsultStage;
  /** 예정(지난 예정 포함). */
  scheduled: number;
  done: number;
}

export interface ConsultationSummary {
  /** 7단계 순서 그대로. */
  stages: StageCount[];
  /** 기간 안에 상담(취소 제외)이 있는 고객 수. */
  customerCount: number;
  scheduledCount: number;
  /** scheduled 중 시각이 지난 것(완료 표시 누락). */
  overdueCount: number;
  doneCount: number;
  canceledCount: number;
}

/** bocare 상담현황 상단: 기간 안의 7단계별 예정/완료 회수와 상담 고객 수. 취소는 단계 집계에서 뺀다. */
export function summarizeConsultations(
  list: readonly Consultation[],
  period: { from?: LocalDate | undefined; to?: LocalDate | undefined },
  now: LocalDateTime,
): ConsultationSummary {
  const stages = new Map<ConsultStage, StageCount>(CONSULT_STAGES.map((s) => [s, { stage: s, scheduled: 0, done: 0 }]));
  const customers = new Set<string>();
  let scheduledCount = 0;
  let overdueCount = 0;
  let doneCount = 0;
  let canceledCount = 0;
  for (const c of list) {
    if (!inPeriod(c, period.from, period.to)) continue;
    const st = consultationState(c, now);
    if (st === 'canceled') {
      canceledCount += 1;
      continue;
    }
    customers.add(consultCustomerKey(c));
    const row = stages.get(c.stage);
    if (!row) continue;
    if (st === 'done') {
      row.done += 1;
      doneCount += 1;
    } else {
      row.scheduled += 1;
      scheduledCount += 1;
      if (st === 'overdue') overdueCount += 1;
    }
  }
  return {
    stages: CONSULT_STAGES.map((s) => stages.get(s) as StageCount),
    customerCount: customers.size,
    scheduledCount,
    overdueCount,
    doneCount,
    canceledCount,
  };
}

export interface CustomerProgress {
  key: string;
  customerId: string | null;
  customerName: string;
  /** 완료한 상담 중 영업 순서가 가장 뒤인 단계(기타상담 제외). 없으면 null. */
  furthestStage: ConsultStage | null;
  /** 가장 최근 완료 상담. */
  lastDone: Pick<Consultation, 'id' | 'stage' | 'at'> | null;
  /** 지금 이후 가장 가까운 예정. */
  next: Pick<Consultation, 'id' | 'stage' | 'at'> | null;
  overdueCount: number;
}

const pipelineIndex = (s: ConsultStage) => PIPELINE_STAGES.indexOf(s);

/**
 * 고객별 영업 진행 상황. 고객 이름은 가장 최근 상담 기록의 이름을 쓴다.
 * 정렬: 지난 예정이 있는 고객 → 다음 예정이 가까운 고객 → 최근 완료가 최근인 고객.
 */
export function customerProgress(list: readonly Consultation[], now: LocalDateTime): CustomerProgress[] {
  const groups = new Map<string, Consultation[]>();
  for (const c of list) {
    if (c.status === 'canceled') continue;
    const k = consultCustomerKey(c);
    const g = groups.get(k);
    if (g) g.push(c);
    else groups.set(k, [c]);
  }
  const out: CustomerProgress[] = [];
  for (const [key, g] of groups) {
    const sorted = [...g].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const latest = sorted[sorted.length - 1] as Consultation;
    let furthestStage: ConsultStage | null = null;
    let lastDone: Consultation | null = null;
    let next: Consultation | null = null;
    let overdueCount = 0;
    for (const c of sorted) {
      const st = consultationState(c, now);
      if (st === 'done') {
        lastDone = c;
        const i = pipelineIndex(c.stage);
        if (i >= 0 && (furthestStage === null || i > pipelineIndex(furthestStage))) furthestStage = c.stage;
      } else if (st === 'upcoming') {
        if (next === null) next = c;
      } else if (st === 'overdue') overdueCount += 1;
    }
    const pick = (c: Consultation | null) => (c === null ? null : { id: c.id, stage: c.stage, at: c.at });
    out.push({
      key,
      customerId: latest.customerId,
      customerName: latest.customerName,
      furthestStage,
      lastDone: pick(lastDone),
      next: pick(next),
      overdueCount,
    });
  }
  const rank = (p: CustomerProgress) => (p.overdueCount > 0 ? 0 : p.next !== null ? 1 : 2);
  return out.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (rank(a) === 1) return (a.next?.at ?? '') < (b.next?.at ?? '') ? -1 : 1;
    const la = a.lastDone?.at ?? '';
    const lb = b.lastDone?.at ?? '';
    return la === lb ? a.key.localeCompare(b.key) : la > lb ? -1 : 1;
  });
}

/** [제안] 같은 설계사의 예정 상담이 이 간격(분) 안에 있으면 겹친다고 본다. */
export const CONSULT_CONFLICT_MINUTES = 60;

const toMinutes = (at: LocalDateTime) => {
  const d = Date.UTC(Number(at.slice(0, 4)), Number(at.slice(5, 7)) - 1, Number(at.slice(8, 10)));
  return d / 60_000 + Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
};

/**
 * 새로(또는 고쳐서) 잡으려는 상담과 시간이 겹치는 같은 설계사의 예정 상담. 등록을 막지 않고 경고만 한다.
 * excludeId 는 수정 중인 자기 자신.
 */
export function findTimeConflicts(
  list: readonly Consultation[],
  candidate: { plannerUserId: string; at: LocalDateTime; excludeId?: string | undefined },
  windowMinutes = CONSULT_CONFLICT_MINUTES,
): Consultation[] {
  const t = toMinutes(candidate.at);
  return list.filter(
    (c) =>
      c.id !== candidate.excludeId &&
      c.plannerUserId === candidate.plannerUserId &&
      c.status === 'scheduled' &&
      Math.abs(toMinutes(c.at) - t) < windowMinutes,
  );
}

/** 완료 표시. 이미 취소된 상담은 바꾸지 않는다(오류). */
export function markConsultationDone<T extends Consultation>(c: T): T {
  if (c.status === 'canceled') throw new Error('취소된 상담은 완료로 바꿀 수 없습니다.');
  return { ...c, status: 'done' };
}

export function cancelConsultation<T extends Consultation>(c: T): T {
  if (c.status === 'done') throw new Error('완료된 상담은 취소할 수 없습니다.');
  return { ...c, status: 'canceled' };
}
