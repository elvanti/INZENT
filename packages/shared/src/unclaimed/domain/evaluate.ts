// 특약 × 사건 평가. 계약 하나를 진료 사건에 대어 후보(청구 가능·확인 필요)와 뺀 것을 낸다. 설계 §5.3~5.4.
import { addDays, addMonths, daysBetween } from '../../hira-disclosure/dates.js';
import { kcdGroupKey } from '../../hira-disclosure/kcd.js';
import { SILSON_RULES, calculateSilson, type SilsonGeneration, type SilsonGrade } from '../../silson/index.js';
import {
  DIAGNOSIS_GROUPS,
  POSSIBLY_EXCLUDED_KCD,
  UNCLAIMED_COMMON,
  inferSilsonGeneration,
  kcdInRanges,
  ruleFor,
  type RiderRule,
  type RuleValue,
  SURGERY_CLASS_CHECK,
} from './rules.js';
import { firstDiagnosisDate, providerKey } from './events.js';
import { riderClassOf, surgeryClassOf, type SurgeryClass } from './surgery-class.js';
import type {
  ExcludeReason,
  ExcludedCandidate,
  MedicalVisit,
  UnclaimedCandidate,
  UnclaimedEvent,
  UnclaimedPolicy,
} from './types.js';

export interface DraftCandidate extends Omit<UnclaimedCandidate, 'tier'> {
  tier: 'claimable' | 'needs_check';
}

export type Evaluated = { candidate: DraftCandidate } | { excluded: ExcludedCandidate };

type Rider = UnclaimedPolicy['riders'][number];

/**
 * 실손은 계약당 한 후보라 riderId 를 넣지 않고, 정액은 같은 코드 특약이 둘일 수 있어 riderId 까지 넣는다.
 * 기관은 공백을 뺀다(PDF 마다 띄어쓰기가 달라도 같은 key). 실손 입원은 같은 날 외래와 갈리게 |inpatient 를 붙인다.
 */
export function candidateKey(
  policyId: string,
  code: string,
  date: string,
  provider: string,
  riderId: string | null,
  careType: UnclaimedEvent['careType'],
): string {
  const base = `${policyId}|${code}|${date}|${providerKey(provider)}`;
  if (riderId !== null) return `${base}|${riderId}`;
  return careType === 'inpatient' ? `${base}|inpatient` : base;
}

/**
 * 결정(해당 없음·청구)을 찾을 key 들: 지금 key 와, 2026-12-10 전 key(기관 원문, 실손 입원 구분 없음).
 * 이미 저장한 결정 파일을 고치지 않고 그대로 읽으려고 둔다.
 */
export function decisionKeysOf(
  c: Pick<UnclaimedCandidate, 'key' | 'policyId' | 'riderId' | 'standardCode'> & {
    event: Pick<UnclaimedCandidate['event'], 'date' | 'provider'>;
  },
  /** 지금 있는 다른 후보 key. 실손 입원의 옛 key 가 같은 날 외래 후보 key 와 같으면 그 결정은 외래 것이다 */
  liveKeys?: ReadonlySet<string>,
): string[] {
  const base = `${c.policyId}|${c.standardCode}|${c.event.date}|${c.event.provider}`;
  const keys = [c.key];
  const add = (k: string) => {
    if (!keys.includes(k)) keys.push(k);
  };
  if (c.standardCode === 'SILSON') {
    // 옛 key 는 입원·외래 구분이 없어, 기관 이름에 공백이 없으면 지금 외래 key 와 같다. 같은 날 외래 후보가 있으면
    // 외래만 '해당 없음'으로 해도 입원까지 빠지므로 입원은 옛 key 로 찾지 않는다(외래가 없으면 옛 입원 결정 그대로)
    if (!(c.key.endsWith('|inpatient') && liveKeys?.has(base))) add(base);
    return keys;
  }
  add(`${base}|${c.riderId}`);
  // 같은 제출본을 다시 열면 예전 특약 id 에 제출본 꼬리표(#input:)가 붙는다(tidyPolicies). 꼬리표 전 key 로 저장한 결정도 찾는다
  const unscoped = c.riderId?.replace(/#input:.*$/, '');
  if (unscoped && unscoped !== c.riderId) {
    add(`${c.policyId}|${c.standardCode}|${c.event.date}|${providerKey(c.event.provider)}|${unscoped}`);
    add(`${base}|${unscoped}`);
  }
  return keys;
}

/** 확인할 것이 하나라도 있으면 확인 필요, 없으면 청구 가능. */
export function tierOf(checks: readonly string[]): 'claimable' | 'needs_check' {
  return checks.length > 0 ? 'needs_check' : 'claimable';
}

export const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;

/** 판정 하나를 만드는 동안 쌓는 근거·확인 사항. 기준값은 use()로만 꺼내 미확인 값을 빠짐없이 모은다. */
class Notes {
  readonly reasons: string[] = [];
  readonly checks: string[] = [];
  check(text: string): void {
    if (!this.checks.includes(text)) this.checks.push(text);
  }
  use<T>(v: RuleValue<T>): T {
    if (!v.verified) this.check(v.note ?? '확인되지 않은 기준값 사용');
    return v.value;
  }
}

interface Ctx {
  policy: UnclaimedPolicy;
  today: string;
}

/** 판정 대상 특약. 실손은 riderId 를 null 로 둔다(key 규칙). */
interface Target {
  code: string;
  label: string;
  riderId: string | null;
}

const silsonTarget = (e: UnclaimedEvent): Target => ({
  code: 'SILSON',
  label: e.injury ? '실손 급여(상해)' : '실손 급여(질병)',
  riderId: null,
});

const fixedTarget = (rider: Rider): Target => ({
  code: rider.standardCode,
  label: rider.riderName,
  riderId: rider.riderId,
});

function excluded(ctx: Ctx, t: Target, e: UnclaimedEvent, reason: ExcludeReason, detail: string): Evaluated {
  return {
    excluded: {
      key: candidateKey(ctx.policy.policyId, t.code, e.date, e.provider, t.riderId, e.careType),
      policyId: ctx.policy.policyId,
      standardCode: t.code,
      label: t.label,
      eventDate: e.date,
      provider: e.provider,
      reason,
      detail,
    },
  };
}

function outsideContract(policy: UnclaimedPolicy, date: string, rider?: Rider): boolean {
  if (date < policy.startDate || (policy.endDate !== null && date > policy.endDate)) return true;
  // 담보 기간이 따로 있으면(실손 상해·질병 담보 시작일이 다른 계약) 그 담보 기간도 본다
  if (rider?.startDate !== undefined && date < rider.startDate) return true;
  return rider?.endDate != null && date > rider.endDate;
}

/** 계약 기간·소멸시효를 보고, 통과하면 null 을 돌려 준다. 기한 계산에 쓴 기준값은 notes 에 남는다. */
function commonExclusion(ctx: Ctx, t: Target, e: UnclaimedEvent, notes: Notes, rider?: Rider): Evaluated | null {
  if (outsideContract(ctx.policy, e.date)) {
    return excluded(
      ctx,
      t,
      e,
      'outside_contract',
      `계약 기간(${ctx.policy.startDate}~${ctx.policy.endDate ?? '유지'}) 밖`,
    );
  }
  if (rider && outsideContract(ctx.policy, e.date, rider)) {
    return excluded(
      ctx,
      t,
      e,
      'outside_contract',
      `${rider.riderName} 보장 기간(${rider.startDate ?? ctx.policy.startDate}~${rider.endDate ?? '유지'}) 밖`,
    );
  }
  const deadline = deadlineOf(e, notes);
  if (ctx.today >= deadline) {
    return excluded(ctx, t, e, 'expired', `청구 기한 ${deadline} 지남`);
  }
  return null;
}

/** 기한 기준일(사건마다 다름, UnclaimedEvent.deadlineFrom) + 소멸시효. */
function deadlineOf(e: UnclaimedEvent, notes: Notes): string {
  return addMonths(e.deadlineFrom, notes.use(UNCLAIMED_COMMON.claimYears) * 12);
}

function build(
  ctx: Ctx,
  rider: Rider,
  t: Target,
  e: UnclaimedEvent,
  notes: Notes,
  estimate: { amount: number | null; formula: string },
): Evaluated {
  const deadline = deadlineOf(e, notes);
  const daysLeft = daysBetween(ctx.today, deadline);
  const urgent = daysLeft <= notes.use(UNCLAIMED_COMMON.urgentDays);
  return {
    candidate: {
      key: candidateKey(ctx.policy.policyId, t.code, e.date, e.provider, t.riderId, e.careType),
      tier: tierOf(notes.checks),
      policyId: ctx.policy.policyId,
      riderId: rider.riderId,
      standardCode: t.code,
      label: t.label,
      event: {
        date: e.date,
        endDate: e.endDate,
        provider: e.provider,
        kcd: e.kcd,
        diseaseName: e.diseaseName,
        careType: e.careType,
        days: e.careType === 'inpatient' ? e.days : e.visitCount,
        visitIds: e.visitIds,
      },
      estimate,
      deadline,
      daysLeft,
      urgent,
      reasons: notes.reasons,
      checks: notes.checks,
    },
  };
}

function evaluateSilson(ctx: Ctx, rider: Rider, e: UnclaimedEvent): Evaluated | null {
  const { policy } = ctx;
  const t = silsonTarget(e);
  const notes = new Notes();
  const early = commonExclusion(ctx, t, e, notes, rider);
  if (early) return early;

  const where = e.careType === 'inpatient' ? `입원 ${e.date}~${e.endDate}` : `외래 ${e.visitCount}회`;
  notes.reasons.push(`${e.provider} ${where}`);

  const inferred = policy.silsonGeneration === null;
  // 세대는 이 담보의 시작일로 추정한다(같은 계약의 다른 담보가 먼저 시작했을 수 있다)
  const generation: SilsonGeneration | null =
    policy.silsonGeneration ?? inferSilsonGeneration(rider.startDate ?? policy.startDate);
  if (generation === null) {
    notes.check('1세대 등 계산 기준 없음');
    return build(ctx, rider, t, e, notes, { amount: null, formula: '계산 기준 없음' });
  }
  if (inferred) notes.reasons.push('세대 추정');
  if (e.splitBill) notes.check('같은 날 입원 명세서가 여러 장(상병·일수 다름) — 한 입원인지 영수증 확인');

  const grade: SilsonGrade = e.providerGrade ?? 'clinic';

  if (e.coveredSelfPay === null) {
    notes.check('영수증 확인');
    if (e.careType === 'outpatient' && e.totalCost !== null) {
      const minRule = SILSON_RULES[generation].outpatientMinDeductible;
      const min = minRule.value[grade];
      if (e.totalCost < min) {
        const unsure = minRule.verified ? '' : '(미확인 기준)';
        return excluded(
          ctx,
          t,
          e,
          'below_deductible',
          `총진료비 ${won(e.totalCost)}이 최소 공제 ${won(min)} 미만${unsure}`,
        );
      }
    }
    return build(ctx, rider, t, e, notes, { amount: null, formula: '급여 본인부담금을 몰라 계산하지 못함' });
  }

  if (e.providerGrade === null) notes.check('기관 등급 추정');
  const result = calculateSilson({
    generation,
    careType: e.careType,
    grade,
    coveredSelfPay: e.coveredSelfPay,
    nonCovered: [],
    pharmacySelfPay: e.pharmacySelfPay ?? undefined,
  });
  for (const u of result.unverified) notes.check(`확인되지 않은 기준 사용: ${u}`);
  if (result.totalPayout <= 0) {
    return excluded(ctx, t, e, 'no_amount', '공제 후 예상 지급액이 0원');
  }
  const formula = result.lines.map((l) => `${l.label}: ${l.formula}`).join(' / ');
  return build(ctx, rider, t, e, notes, { amount: result.totalPayout, formula });
}

function evaluateDiagnosis(
  ctx: Ctx,
  rider: Rider,
  rule: Extract<RiderRule, { kind: 'diagnosis' }>,
  fixedEvents: readonly UnclaimedEvent[],
  visits: readonly MedicalVisit[],
  dataFrom: string | null,
): Evaluated[] {
  const { policy } = ctx;
  const group = DIAGNOSIS_GROUPS[rule.group];
  const t = fixedTarget(rider);
  const out: Evaluated[] = [];
  const matched = fixedEvents.filter(
    (e) => (e.kind === 'diagnosis' || e.kind === 'fracture' || e.kind === 'burn') && e.ruleGroup === rule.group,
  );
  // 같은 날·같은 기관에서 골절 부위가 둘이어도 한 사고라 진단금은 1회로 본다.
  const events = sameDayGroups(matched).map((list) => ({
    ...mergeVisits(list),
    confident: list.some((x) => x.confident),
  }));

  for (const groupEvent of events) {
    let e = groupEvent;
    const notes = new Notes();
    notes.use(group.ranges);

    if (e.kind === 'diagnosis') {
      const first = firstDiagnosisDate(
        visits.filter((v) => v.date <= ctx.today),
        group,
      );
      if (first !== null && first < policy.startDate) {
        // 특약이 들어 있으면 보험사가 인수한 것이라 빼지 않는다. 다만 고지하지 않았거나 약관이 최초 진단만 보장할 수
        // 있어 확인으로 남기고, 사건은 계약 뒤 첫 진단으로 다시 잡는다(계약 전 날짜면 계약 기간 밖으로 빠진다).
        const after = visits
          .filter((v) => e.visitIds.includes(v.id) && v.date >= policy.startDate && v.date <= ctx.today)
          .sort((a, b) => cmp(a.date, b.date) || cmp(a.id, b.id));
        const head = after[0];
        if (head) {
          const endDate = head.careType === 'inpatient' ? addDays(head.date, Math.max(head.days, 1) - 1) : head.date;
          e = {
            ...e,
            date: head.date,
            endDate,
            deadlineFrom: head.date,
            provider: head.provider,
            providerGrade: head.providerGrade,
            careType: head.careType === 'inpatient' ? 'inpatient' : 'outpatient',
            kcd: head.kcd,
            diseaseName: head.diseaseName,
            days: head.days,
            visitIds: after.map((v) => v.id),
            visitCount: after.length,
          };
        }
        notes.check(`가입 전(${first}) ${group.label} 진단 기록 — 고지 여부·최초 진단 조건 확인`);
      } else if (dataFrom === null || dataFrom > policy.startDate) notes.check('가입 전 진단 여부 모름');
    }

    const early = commonExclusion(ctx, t, e, notes, rider);
    if (early) {
      out.push(early);
      continue;
    }

    if (rider.amount <= 0) {
      out.push(excluded(ctx, t, e, 'no_amount', '가입금액 없음'));
      continue;
    }
    let amount: number | null = rider.amount;
    let formula = `가입금액 ${won(rider.amount)}`;

    let waitingUnsure = false;
    if (rule.waitingDays) {
      const days = notes.use(rule.waitingDays);
      if (e.date < addDays(policy.startDate, days)) {
        if (rule.waitingDays.verified) {
          out.push(excluded(ctx, t, e, 'waiting_period', `면책 기간(계약일 + ${days}일) 안`));
          continue;
        }
        // 면책 기간이 상품마다 달라 제외하지 않고 확인으로 남긴다.
        waitingUnsure = true;
        amount = null;
        formula = '면책 기간 확인 전';
        notes.check('면책 기간일 수 있음(약관 확인)');
      }
    }
    if (rule.reduction && !waitingUnsure) {
      const days = notes.use(rule.reduction.days);
      const rate = notes.use(rule.reduction.rate);
      if (e.date < addDays(policy.startDate, days)) {
        amount = Math.floor(rider.amount * rate);
        formula = `가입금액 ${won(rider.amount)} × ${Math.round(rate * 100)}%(감액 기간)`;
        notes.check('감액 기간 안: 지급률 확인');
      }
    }
    if (!e.confident) notes.check('의증일 수 있음');
    if (rule.alwaysCheck) notes.check(rule.alwaysCheck);

    notes.reasons.push(`${group.label} ${e.visitCount > 1 ? `${e.visitCount}회 ` : ''}${e.date} ${e.provider}`);
    out.push(build(ctx, rider, t, e, notes, { amount, formula }));
  }
  return out;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const NO_CAUSE_CHECK = '질병·상해 구분 확인(상병 없음)';
const MIXED_CAUSE_CHECK = '질병·상해 구분 확인(상병 엇갈림)';
const SAME_DAY_INPATIENT_CHECK = '같은 날 시작한 입원 기록 여러 줄(입원일수 확인)';

/**
 * 후보 key 는 사건일·기관으로 정해지므로 같은 날·같은 기관 사건은 특약마다 한 건으로 합친다.
 * 합치지 않으면 key 가 겹치고(하나를 대상 아님 처리하면 둘 다 사라짐) 합계가 부풀어 오른다.
 */
function sameDayGroups(events: readonly UnclaimedEvent[]): UnclaimedEvent[][] {
  const groups = new Map<string, UnclaimedEvent[]>();
  for (const e of events) {
    const k = `${e.date}|${providerKey(e.provider)}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.values()];
}

/** 첫 사건을 바탕으로 진료 id 를 합친다. */
function mergeVisits(list: readonly UnclaimedEvent[]): UnclaimedEvent {
  const e: UnclaimedEvent = { ...list[0]!, visitIds: [...new Set(list.flatMap((x) => x.visitIds))] };
  e.visitCount = e.visitIds.length;
  return e;
}
const PRIOR_SAME_DISEASE_CHECK = '가입 전 같은 병 진료 기록';

/**
 * 수술비·입원일당 공통 확인(R14·R15). 질병 담보에서 보장 제외일 수 있는 상병이면 미확인 기준으로,
 * 가입 전에 같은 병(kcdGroupKey) 진료가 있으면 고지·부담보 대상일 수 있어 확인 필요로 둔다.
 */
function coverageChecks(
  ctx: Ctx,
  cause: 'disease' | 'injury',
  e: UnclaimedEvent,
  visits: readonly MedicalVisit[],
  notes: Notes,
): void {
  if (e.kcd === null) return;
  if (cause === 'disease' && kcdInRanges(e.kcd, POSSIBLY_EXCLUDED_KCD.value)) notes.use(POSSIBLY_EXCLUDED_KCD);
  const g = kcdGroupKey(e.kcd);
  if (visits.some((v) => v.kcd !== null && v.date < ctx.policy.startDate && kcdGroupKey(v.kcd) === g)) {
    notes.check(PRIOR_SAME_DISEASE_CHECK);
  }
}

/** 같은 날·같은 기관 수술은 특약마다 한 후보로 합친다(수술비는 같은 날 여러 수술이어도 1회로 보는 게 보수적이다). */
function evaluateSurgery(
  ctx: Ctx,
  rider: Rider,
  rule: Extract<RiderRule, { kind: 'surgery' }>,
  fixedEvents: readonly UnclaimedEvent[],
  visits: readonly MedicalVisit[],
): Evaluated[] {
  const out: Evaluated[] = [];
  const t = fixedTarget(rider);
  const groups = new Map<string, UnclaimedEvent[]>();
  for (const e of fixedEvents) {
    if (e.kind !== 'surgery') continue;
    // 상병을 못 찾은 수술은 원인을 모르므로 질병·상해 수술비 양쪽에 확인 필요로 낸다.
    if (e.kcd !== null && (e.injury ? 'injury' : 'disease') !== rule.cause) continue;
    const k = `${e.date}|${providerKey(e.provider)}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }

  const isExcludedName = (x: UnclaimedEvent): boolean =>
    rule.excludeNames.some((n) => (x.surgeryName ?? '').includes(n));
  for (const all of groups.values()) {
    const list = all.filter((x) => !isExcludedName(x));
    if (list.length === 0) {
      out.push(excluded(ctx, t, all[0]!, 'rider_excluded_name', '백내장·대장용종 등 제외 수술'));
      continue;
    }
    const sorted = [...list].sort(
      (a, b) => cmp(a.provider, b.provider) || cmp(a.surgeryName ?? '', b.surgeryName ?? ''),
    );
    const head = sorted[0]!;
    const e: UnclaimedEvent = {
      ...head,
      visitIds: [...new Set(sorted.flatMap((x) => x.visitIds))],
    };
    e.visitCount = e.visitIds.length;
    const names = sorted.map((x) => x.surgeryName ?? '');

    const notes = new Notes();
    const early = commonExclusion(ctx, t, e, notes, rider);
    if (early) {
      out.push(early);
      continue;
    }
    if (rider.amount <= 0) {
      out.push(excluded(ctx, t, e, 'no_amount', '가입금액 없음'));
      continue;
    }
    notes.reasons.push(`${e.provider} ${names.join('·')}`);
    if (sorted.every((x) => x.surgeryLevel === 'check')) notes.check('수술인지 확인');
    if (e.kcd === null) notes.check(e.causeMixed ? MIXED_CAUSE_CHECK : NO_CAUSE_CHECK);
    coverageChecks(ctx, rule.cause, e, visits, notes);
    // 종수술 특약: 표준 수술분류표로 수술의 종이 정해지면 그 종 특약만 가입금액으로 내고 다른 종은 뺀다
    const riderCls = rule.alwaysCheck === SURGERY_CLASS_CHECK ? riderClassOf(rider.riderName) : null;
    if (riderCls !== null) {
      const found = sorted.map((x) => surgeryClassOf(x.surgeryName ?? '', e.kcd));
      const known = found.filter((x): x is SurgeryClass => x !== null && x !== 'none');
      // 같은 날 여러 수술이면 가장 높은 종(보험사는 보통 하나만 준다). 하나라도 모르면 종을 정하지 않는다
      if (found.every((x) => x === 'none')) {
        out.push(excluded(ctx, t, e, 'no_rider', '표준 수술분류표에 없는 처치'));
        continue;
      }
      if (known.length === found.length) {
        const top = known.reduce((a, b) => (b.cls > a.cls ? b : a));
        // 통상 = 표준 표 항목은 없지만 보험사들이 보통 그 종으로 지급하는 수술
        const where = top.item === '통상' ? '통상 분류' : `표준 분류표 ${top.item}항`;
        if (top.cls !== riderCls) {
          out.push(excluded(ctx, t, e, 'no_rider', `${top.cls}종 수술(${where}) — ${riderCls}종 특약 아님`));
          continue;
        }
        notes.reasons.push(
          top.item === '통상' ? `통상 분류 → ${top.cls}종 수술` : `표준 수술분류표 ${top.item}항 → ${top.cls}종 수술`,
        );
        notes.check('가입 상품 약관의 수술분류표로 종 확인');
        out.push(
          build(ctx, rider, t, e, notes, {
            amount: rider.amount,
            formula: `${top.cls}종 수술 가입금액 ${won(rider.amount)}`,
          }),
        );
        continue;
      }
    }
    if (rule.alwaysCheck) {
      // 종수술·병원 등급 수술은 분류표 없이 금액을 알 수 없다.
      notes.check(rule.alwaysCheck);
      out.push(build(ctx, rider, t, e, notes, { amount: null, formula: '종·등급별 지급액은 분류표로 확인' }));
      continue;
    }
    out.push(
      build(ctx, rider, t, e, notes, {
        amount: rider.amount,
        formula: `가입금액 ${won(rider.amount)} × 1회`,
      }),
    );
  }
  return out;
}

function evaluateInpatientDaily(
  ctx: Ctx,
  rider: Rider,
  rule: Extract<RiderRule, { kind: 'inpatient_daily' }>,
  fixedEvents: readonly UnclaimedEvent[],
  visits: readonly MedicalVisit[],
): Evaluated[] {
  const out: Evaluated[] = [];
  const t = fixedTarget(rider);
  const matched = fixedEvents.filter(
    (e) => e.kind === 'inpatient' && e.days >= 1 && (e.injury ? 'injury' : 'disease') === rule.cause,
  );
  for (const list of sameDayGroups(matched)) {
    // 같은 날 시작한 입원 줄이 여럿이면 같은 입원이 나뉜 명세서일 수 있어 일수를 더하지 않고 긴 쪽만 센다.
    const longest = [...list].sort((a, b) => b.days - a.days)[0]!;
    const e: UnclaimedEvent = { ...mergeVisits(list), days: longest.days, endDate: longest.endDate };
    e.deadlineFrom = e.endDate;
    const notes = new Notes();
    if (list.length > 1) notes.check(SAME_DAY_INPATIENT_CHECK);
    const early = commonExclusion(ctx, t, e, notes, rider);
    if (early) {
      out.push(early);
      continue;
    }
    if (rider.amount <= 0) {
      out.push(excluded(ctx, t, e, 'no_amount', '가입금액 없음'));
      continue;
    }
    notes.reasons.push(`${e.provider} 입원 ${e.date}~${e.endDate}(${e.days}일)`);
    coverageChecks(ctx, rule.cause, e, visits, notes);
    out.push(
      build(ctx, rider, t, e, notes, {
        amount: rider.amount * e.days,
        formula: `일당 ${won(rider.amount)} × ${e.days}일`,
      }),
    );
  }
  return out;
}

/** 계약 하나의 특약을 사건에 대어 후보·제외를 낸다. 규칙이 없는 특약은 낼 것이 없다(notEvaluated 는 호출부). */
export function evaluatePolicy(
  policy: UnclaimedPolicy,
  silsonEvents: readonly UnclaimedEvent[],
  fixedEvents: readonly UnclaimedEvent[],
  visits: readonly MedicalVisit[],
  dataFrom: string | null,
  today: string,
): Evaluated[] {
  const ctx: Ctx = { policy, today };
  const out: Evaluated[] = [];

  const injuryRider = policy.riders.find((r) => r.standardCode === 'SIL_01');
  const diseaseRider = policy.riders.find((r) => r.standardCode === 'SIL_03');
  // 같은 원인 담보가 갱신으로 여러 줄이면(과거·현재 기간) 사고일을 보장하는 줄을 쓴다. 목록 순서로 고르면 과거 줄이 먼저일 때 계약 기간 밖이 된다
  const riderOn = (code: string, date: string) => {
    const same = policy.riders.filter((r) => r.standardCode === code);
    return same.find((r) => !outsideContract(policy, date, r)) ?? same[0];
  };
  for (const e of silsonEvents) {
    const rider = riderOn(e.injury ? 'SIL_01' : 'SIL_03', e.date);
    if (!rider) {
      // 실손이 아예 없는 계약은 남길 것이 없다. 실손은 있는데 원인 담보가 없을 때만 이유를 남긴다.
      if (injuryRider || diseaseRider) {
        out.push(
          excluded(ctx, silsonTarget(e), e, 'no_rider', `해당 원인(${e.injury ? '상해' : '질병'}) 실손 담보 없음`),
        );
      }
      continue;
    }
    const r = evaluateSilson(ctx, rider, e);
    if (r) out.push(r);
  }

  for (const rider of policy.riders) {
    const rule = ruleFor(rider.standardCode);
    if (!rule) continue;
    if (rule.kind === 'diagnosis') out.push(...evaluateDiagnosis(ctx, rider, rule, fixedEvents, visits, dataFrom));
    else if (rule.kind === 'surgery') out.push(...evaluateSurgery(ctx, rider, rule, fixedEvents, visits));
    else if (rule.kind === 'inpatient_daily')
      out.push(...evaluateInpatientDaily(ctx, rider, rule, fixedEvents, visits));
  }
  return out;
}
