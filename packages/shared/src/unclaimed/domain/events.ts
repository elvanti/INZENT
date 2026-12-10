// 진료·수술 자료를 판정 규칙이 보는 사건 단위로 묶는다. 설계 §5.4~5.5.
import { addDays, addMonths, chainIntervals } from '../../hira-disclosure/dates.js';
import { isPharmacy, kcdGroupKey } from '../../hira-disclosure/kcd.js';
import { DIAGNOSIS_GROUPS, UNCLAIMED_COMMON, isInjuryKcd, kcdInGroup, type DiagnosisGroup } from './rules.js';
import type { MedicalProcedure, MedicalVisit, UnclaimedEvent } from './types.js';

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 같은 id 하나로 줄이고 날짜·기관·id 순으로 정렬한다. */
export function dedupeVisits(visits: readonly MedicalVisit[]): MedicalVisit[] {
  const byId = new Map<string, MedicalVisit>();
  for (const v of visits) if (!byId.has(v.id)) byId.set(v.id, v);
  return [...byId.values()].sort((a, b) => cmp(a.date, b.date) || cmp(a.provider, b.provider) || cmp(a.id, b.id));
}

/** 오늘 이후 진료를 빼고 중복을 없앤다. 약국 줄은 careType 이나 기관명으로 가린다. */
function usable(visits: readonly MedicalVisit[], today: string): MedicalVisit[] {
  return dedupeVisits(visits).filter((v) => v.date <= today);
}

/** 기관 비교용 이름. 심평원 출력마다 띄어쓰기가 달라 공백을 뺀다. */
export const providerKey = (provider: string): string => provider.replace(/\s+/g, '');

/**
 * 진료가 그 날을 덮는지. 입원만 입원 기간을 덮는다. 심평원 외래 줄의 days 는 한 명세서의 내원 일수라
 * 이어진 날이 아니므로 외래는 그 날 하나만 덮는다.
 */
const covers = (v: MedicalVisit, date: string): boolean =>
  v.careType === 'inpatient' ? v.date <= date && date <= addDays(v.date, Math.max(v.days, 1) - 1) : v.date === date;

const isPharmacyLine = (v: MedicalVisit): boolean => v.careType === 'pharmacy' || isPharmacy(v.provider);

const sumOrNull = (xs: readonly (number | null)[]): number | null =>
  xs.some((x) => x !== null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : null;

function baseEvent(kind: UnclaimedEvent['kind'], v: MedicalVisit): UnclaimedEvent {
  const inpatient = v.careType === 'inpatient';
  const endDate = inpatient ? addDays(v.date, Math.max(v.days, 1) - 1) : v.date;
  return {
    kind,
    date: v.date,
    endDate,
    deadlineFrom: inpatient ? endDate : v.date,
    provider: v.provider,
    providerGrade: v.providerGrade,
    careType: inpatient ? 'inpatient' : 'outpatient',
    injury: isInjuryKcd(v.kcd),
    kcd: v.kcd,
    diseaseName: v.diseaseName,
    days: v.days,
    visitIds: [v.id],
    coveredSelfPay: v.coveredSelfPay,
    pharmacySelfPay: null,
    totalCost: v.totalCost,
    visitCount: 1,
    ruleGroup: null,
    confident: false,
    surgeryLevel: null,
    surgeryName: null,
    causeMixed: false,
    splitBill: false,
  };
}

/** 실손 후보 단위: 입원 1줄, 같은 날·같은 기관 외래, 금액 없는 외래 묶음, 약국. */
export function buildSilsonEvents(visits: readonly MedicalVisit[], today: string): UnclaimedEvent[] {
  const lines = usable(visits, today);
  const events: UnclaimedEvent[] = [];
  const outByDay = new Map<string, UnclaimedEvent>();
  const pharmacyOnly = new Set<UnclaimedEvent>(); // 외래 없이 약국만 있는 사건. 기관명을 못 알아봐도 외래 묶음에 넣지 않는다.

  // 같은 날·같은 기관 입원은 한 입원으로 합친다(명세서가 나뉘어 와도 실손은 입원 하나). 상병·일수가 엇갈리면 확인 표시
  const inByDay = new Map<string, UnclaimedEvent>();
  for (const v of lines.filter((x) => x.careType === 'inpatient')) {
    const key = `${v.date}|${providerKey(v.provider)}`;
    const cur = inByDay.get(key);
    if (!cur) {
      const e = baseEvent('silson_visit', v);
      inByDay.set(key, e);
      events.push(e);
      continue;
    }
    if (cur.kcd !== v.kcd || cur.days !== v.days) cur.splitBill = true;
    cur.visitIds.push(v.id);
    cur.coveredSelfPay = sumOrNull([cur.coveredSelfPay, v.coveredSelfPay]);
    cur.totalCost = sumOrNull([cur.totalCost, v.totalCost]);
    if (v.days > cur.days) {
      cur.days = v.days;
      cur.endDate = addDays(v.date, Math.max(v.days, 1) - 1);
      cur.deadlineFrom = cur.endDate;
    }
  }

  for (const v of lines.filter((x) => x.careType === 'outpatient' && !isPharmacyLine(x))) {
    const key = `${v.date}|${providerKey(v.provider)}`;
    const cur = outByDay.get(key);
    if (!cur) {
      const e = baseEvent('silson_visit', v);
      outByDay.set(key, e);
      events.push(e);
    } else {
      // 상병은 첫 줄을 유지하고 금액·id 만 더한다.
      cur.visitIds.push(v.id);
      cur.coveredSelfPay = sumOrNull([cur.coveredSelfPay, v.coveredSelfPay]);
      cur.totalCost = sumOrNull([cur.totalCost, v.totalCost]);
    }
  }

  for (const v of lines.filter(isPharmacyLine)) {
    const sameDay = events.find(
      (e) => e.careType === 'outpatient' && e.date === v.date && !isPharmacy(e.provider) && !pharmacyOnly.has(e),
    );
    if (sameDay) {
      sameDay.visitIds.push(v.id);
      sameDay.pharmacySelfPay = sumOrNull([sameDay.pharmacySelfPay, v.coveredSelfPay]);
    } else {
      const e = baseEvent('silson_visit', v);
      e.careType = 'outpatient';
      e.pharmacySelfPay = v.coveredSelfPay;
      // 약국 금액을 알면 외래 본인부담은 0원(같은 날 외래 없음), 약국 금액도 모르면 null
      e.coveredSelfPay = v.coveredSelfPay === null ? null : 0;
      pharmacyOnly.add(e);
      events.push(e);
    }
  }

  return chainNoAmount(events, today, pharmacyOnly).sort(
    (a, b) => cmp(a.date, b.date) || cmp(a.provider, b.provider) || cmp(a.visitIds[0]!, b.visitIds[0]!),
  );
}

/**
 * 금액 없는 외래를 같은 기관·같은 병군끼리 이어 한 사건으로 만든다.
 * 시효가 지난 진료도 묶음에 넣어 사건일(key)은 처음 진료로 고정한다. 빼고 묶으면 첫 진료가 시효를 넘길 때 key 가 바뀌어
 * '대상 아님'으로 뺀 묶음이 다시 나온다. 대신 기한·횟수·금액은 시효 안 진료로만 세어 묶음 전체가 만료로 보이지 않게 한다(R2).
 */
function chainNoAmount(
  events: UnclaimedEvent[],
  today: string,
  pharmacyOnly: ReadonlySet<UnclaimedEvent>,
): UnclaimedEvent[] {
  const years = UNCLAIMED_COMMON.claimYears.value;
  const keep: UnclaimedEvent[] = [];
  const groups = new Map<string, UnclaimedEvent[]>();
  for (const e of events) {
    const chainable =
      e.careType === 'outpatient' && e.coveredSelfPay === null && !isPharmacy(e.provider) && !pharmacyOnly.has(e);
    if (!chainable) {
      keep.push(e);
      continue;
    }
    const key = `${e.provider}|${e.kcd ? kcdGroupKey(e.kcd) : ''}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  for (const list of groups.values()) {
    const chains = chainIntervals(
      list.map((e) => ({ start: e.date, end: e.date })),
      UNCLAIMED_COMMON.outpatientChainGapDays.value,
    );
    for (const c of chains) {
      const members = list.filter((e) => e.date >= c.start && e.date <= c.end);
      const live = members.filter((m) => today < addMonths(m.date, years * 12));
      // 모두 시효가 지났으면 전원으로 세어 만료로 제외된 것이 보이게 한다.
      const counted = live.length > 0 ? live : members;
      const head = { ...members[0]! };
      head.visitIds = counted.flatMap((m) => m.visitIds);
      head.visitCount = counted.reduce((s, m) => s + m.visitCount, 0);
      head.totalCost = sumOrNull(counted.map((m) => m.totalCost));
      head.pharmacySelfPay = sumOrNull(counted.map((m) => m.pharmacySelfPay));
      head.endDate = c.end;
      head.deadlineFrom = counted[0]!.date;
      keep.push(head);
    }
  }
  return keep;
}

/** 그 군 코드가 처음 나온 날. 없으면 null. 오늘 이후 자료도 거르지 않는다(호출부가 거른다). */
export function firstDiagnosisDate(visits: readonly MedicalVisit[], group: DiagnosisGroup): string | null {
  let first: string | null = null;
  for (const v of visits) {
    if (v.kcd && !isPharmacyLine(v) && kcdInGroup(v.kcd, group) && (first === null || v.date < first)) first = v.date;
  }
  return first;
}

function isConfident(group: readonly MedicalVisit[], procedures: readonly MedicalProcedure[]): boolean {
  if (new Set(group.map((v) => v.date)).size >= 2) return true;
  if (group.some((v) => v.careType === 'inpatient')) return true;
  return group.some((v) =>
    procedures.some(
      (p) => p.level === 'surgery' && covers(v, p.date) && providerKey(p.provider) === providerKey(v.provider),
    ),
  );
}

function groupEvent(
  kind: UnclaimedEvent['kind'],
  groupId: string,
  members: readonly MedicalVisit[],
  procedures: readonly MedicalProcedure[],
): UnclaimedEvent {
  const first = members[0]!;
  // 진단금은 진단일에 청구권이 생긴다. 추적 진료까지 늘리면 기한이 늘고 대조 기간이 넓어져, 사건 기간은 첫 진료 자기 기간으로 둔다.
  const e = baseEvent(kind, first);
  e.deadlineFrom = first.date;
  e.visitIds = members.map((v) => v.id);
  e.visitCount = members.length;
  e.ruleGroup = groupId;
  e.confident = isConfident(members, procedures);
  return e;
}

/** 진단·골절·화상·수술·입원 사건. 계약과 무관하게 진료 자료만 본다. */
export function buildFixedEvents(
  visits: readonly MedicalVisit[],
  procedures: readonly MedicalProcedure[],
  today: string,
): UnclaimedEvent[] {
  const lines = usable(visits, today);
  const care = lines.filter((v) => !isPharmacyLine(v));
  // 같은 날·기관·이름이 겹친 수술 줄은 한 건으로 본다.
  const seenProc = new Set<string>();
  const procs = procedures.filter((p) => {
    const k = `${p.date}|${providerKey(p.provider)}|${p.name}`;
    if (p.date > today || seenProc.has(k)) return false;
    seenProc.add(k);
    return true;
  });
  const events: UnclaimedEvent[] = [];

  const diagnosisIds = [
    'cancer',
    'minor_cancer',
    'cerebrovascular',
    'stroke',
    'cerebral_hemorrhage',
    'ischemic_heart',
    'acute_mi',
  ] as const;
  for (const id of diagnosisIds) {
    const members = care.filter((v) => v.kcd && kcdInGroup(v.kcd, DIAGNOSIS_GROUPS[id]));
    if (members.length) events.push(groupEvent('diagnosis', id, members, procs));
  }

  for (const id of ['fracture', 'fracture_no_tooth'] as const) {
    const members = care.filter((v) => v.kcd && kcdInGroup(v.kcd, DIAGNOSIS_GROUPS[id]));
    const byPart = new Map<string, MedicalVisit[]>();
    for (const v of members) byPart.set(kcdGroupKey(v.kcd!), [...(byPart.get(kcdGroupKey(v.kcd!)) ?? []), v]);
    for (const list of byPart.values()) {
      const chains = chainIntervals(
        list.map((v) => ({ start: v.date, end: baseEvent('fracture', v).endDate })),
        UNCLAIMED_COMMON.fractureEpisodeDays.value,
      );
      for (const c of chains) {
        const inChain = list.filter((v) => v.date >= c.start && v.date <= c.end);
        events.push(groupEvent('fracture', id, inChain, procs));
      }
    }
  }

  const burn = care.filter((v) => v.kcd && kcdInGroup(v.kcd, DIAGNOSIS_GROUPS.burn));
  if (burn.length) events.push(groupEvent('burn', 'burn', burn, procs));

  for (const p of procs) {
    // 심평원 기본 진료는 입원 시작일만 있어 입원 둘째 날 이후 수술은 같은 날 진료가 없다. 그 날을 덮는 진료에서 상병을 찾는다.
    const at = care.filter((v) => providerKey(v.provider) === providerKey(p.provider) && covers(v, p.date));
    const base = at.find((v) => v.date === p.date && v.kcd) ?? at.find((v) => v.kcd) ?? at[0];
    const e: UnclaimedEvent = baseEvent(
      'surgery',
      base ?? {
        id: '',
        date: p.date,
        provider: p.provider,
        providerGrade: null,
        careType: 'outpatient',
        days: 1,
        kcd: null,
        diseaseName: '',
        medicine: '',
        totalCost: null,
        coveredSelfPay: null,
        nonCoveredSelfPay: null,
        source: 'manual',
      },
    );
    // 수술비 사건은 수술한 날 하루다(기한·대조도 그 날 기준).
    e.date = p.date;
    e.endDate = p.date;
    e.deadlineFrom = p.date;
    e.provider = p.provider;
    e.visitIds = at.map((v) => v.id);
    e.visitCount = e.visitIds.length;
    e.surgeryLevel = p.level;
    e.surgeryName = p.name;
    // 덮는 진료 상병이 질병·상해로 엇갈리면 어느 쪽 수술비인지 정하지 않는다(잘못된 청구 가능 방지).
    if (new Set(at.filter((v) => v.kcd).map((v) => isInjuryKcd(v.kcd))).size > 1) {
      e.kcd = null;
      e.injury = false;
      e.causeMixed = true;
    }
    events.push(e);
  }

  for (const v of care.filter((x) => x.careType === 'inpatient')) events.push(baseEvent('inpatient', v));

  return events.sort((a, b) => cmp(a.date, b.date) || cmp(a.kind, b.kind) || cmp(a.provider, b.provider));
}
