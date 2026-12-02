// 진료 이력 → 알릴의무(고지의무) 판정. AI 를 쓰지 않는 규칙 엔진이다.
//
// 기준(사용자 지시 2026-11-13):
// [표준체]
//   S1 3개월 이내 질병확정·의심소견, 치료, 입원, 수술, 투약
//   S2 마약 또는 약물 상시 복용
//   S3 1년 이내 의사 진찰 또는 검사 후 추가검사(재검사)
//   S4 5년 이내 입원(일수 무관 — 2026-11-29 사용자 기준, 이전 3일 기준 폐기), 수술(제왕절개 포함), 계속하여 7일 이상 치료, 계속하여 30일 이상 투약
// [간편체]
//   E1 3개월 이내 입원, 수술, 추가검사(재검사), 필요소견, 질병확정·의심진단
//   E2 10년 이내 입원, 수술(제왕절개 포함)
//   E3 5년 이내 암, 협심증, 심근경색, 심장판막증, 간경화증, 뇌졸중(뇌경색·뇌출혈)
// [주의]
//   - 치과 치료는 알릴의무 작성 대상이 아니다.
//   - 간편: 3개월 이내 진료가 있어도 이전부터 같은 병으로 다니던 것이면(재진단 아님) 고지하지 않는다.
//
// 자료로 알 수 없는 것(의심소견·필요소견, 상품별 세부 기준)은 '확인 필요'로 남긴다.
import { addDays, addMonths, chainIntervals, daysBetween, overlaps, type Chain, type Interval } from './dates.js';
import { isDentalKcd, isDentalProvider, isPharmacy, kcdGroupKey, majorDiseaseOf } from './kcd.js';
import type { BasicVisit, DetailItem, HiraHistory, PrescriptionItem } from './types.js';

export interface DisclosureOptions {
  /** 판정 기준일(YYYY-MM-DD). 없으면 PDF 출력일, 그것도 없으면 오류. */
  referenceDate?: string;
  /** 표준체 5년 입원 기준 일수. 기본 1(하루 입원도 고지, 2026-11-29 사용자 기준). 상품 기준이 따로 있을 때만 올린다 — 이보다 짧은 입원은 '확인 필요'. */
  inpatientMinDays?: number;
  /** '계속하여 투약' 판단: 같은 성분 처방 사이 빈 날이 이 이하이면 이어진 것으로 본다. 기본 7일. (계속 치료는 진료 횟수로 센다) */
  continuityGapDays?: number;
  /** 상시 복용 판단: 같은 성분 처방 사이 빈 날 허용. 기본 30일. */
  chronicGapDays?: number;
  /** 상시 복용으로 보는 최소 연속 투약일수. 기본 90일. */
  chronicMinDays?: number;
  /** 약국 조제를 며칠 전 병원 진료까지 연결할지. 기본 4일(처방전 유효기간 3일 + 여유). */
  pharmacyLookbackDays?: number;
  /** 같은 기관에서 검사 후 이 일수 안에 다시 검사하면 추가검사(재검사)로 의심한다. 기본 90일. */
  retestWindowDays?: number;
}

export type Verdict = 'disclose' | 'check' | 'skip';

export interface Finding {
  /** 질병 묶음 키(KCD 앞 3자리). 상병을 못 찾은 투약은 'UNLINKED' */
  groupKey: string;
  kcd: string;
  diseaseName: string;
  /** disclose = 고지, check = 확인 필요, skip = 해당 사실은 있으나 고지 대상 아님(이유 참고) */
  verdict: Verdict;
  reasons: string[];
}

export interface QuestionResult {
  id: 'S1' | 'S2' | 'S3' | 'S4' | 'E1' | 'E2' | 'E3';
  product: '표준체' | '간편체';
  label: string;
  from: string;
  to: string;
  /** 고지할 것이 하나라도 있으면 '예', 확인할 것만 있으면 '확인 필요', 없으면 '아니오' */
  answer: '예' | '확인 필요' | '아니오';
  findings: Finding[];
  notes: string[];
}

export interface SurgeryRecord {
  date: string;
  provider: string;
  name: string;
  /** surgery = 수술로 봄, check = 수술인지 확인 필요(처치·시술일 수 있음) */
  level: 'surgery' | 'check';
}

export interface MedicationCourse extends Chain {
  ingredient: string;
  drugNames: string[];
}

export interface DiseaseSummary {
  groupKey: string;
  kcd: string;
  kcds: string[];
  diseaseName: string;
  firstDate: string;
  lastDate: string;
  providers: string[];
  outpatientVisits: number;
  inpatientStays: { date: string; days: number; provider: string }[];
  surgeries: SurgeryRecord[];
  exams: { date: string; provider: string; names: string[] }[];
  medications: MedicationCourse[];
  /** 병원 진료(외래·입원) 날짜와 기관 — 계속 치료 횟수를 센다 */
  visits: { date: string; provider: string }[];
  majorDisease: string | null;
  /** 한 줄 요약 */
  line: string;
}

export interface ExcludedRecord {
  reason: string;
  date: string;
  provider: string;
  text: string;
}

export interface DisclosureReport {
  referenceDate: string;
  /** 자료에 있는 가장 이른 날 ~ 가장 늦은 날 */
  dataFrom: string | null;
  dataTo: string | null;
  standard: QuestionResult[];
  simplified: QuestionResult[];
  diseases: DiseaseSummary[];
  excluded: ExcludedRecord[];
  warnings: string[];
  options: Required<Omit<DisclosureOptions, 'referenceDate'>>;
}

export const DEFAULT_DISCLOSURE_OPTIONS: Required<Omit<DisclosureOptions, 'referenceDate'>> = {
  inpatientMinDays: 1,
  continuityGapDays: 7,
  chronicGapDays: 30,
  chronicMinDays: 90,
  pharmacyLookbackDays: 4,
  retestWindowDays: 90,
};

// ── 분류 규칙 ──────────────────────────────────────────────────────────

/** 수술로 보는 이름. 처치·시술은 들어가지 않게 좁게 잡는다. */
const SURGERY_NAME =
  /냉동응고|수술|절제술|적출술|치환술|성형술|문합술|이식술|고정술|개두술|개흉술|개복술|제왕절개|재건술|우회술|복강경하|관절경하|흉강경하/;
/** 수술 분류 안의 처치·재료(수술로 보지 않음). 응급고정술은 목 보호대(Cervical Collar)·부목을 채우는 처치다(실제 심평원 자료, 2026-11-29). */
const NOT_SURGERY =
  /응급고정|COLLAR|보조기|보호대|드레싱|소독|부목|캐스트|기브스|석고|치료재료|재료대|창상처치|단순처치|도뇨|관장|천자|세척|흡인|치석|충전|치근|치주|발치|교정|처치료|FORCEPS|SNARE|CLIP|NEEDLE/i;
const EXAM_CATEGORY = /^(검사료|영상진단|특수장비)/;
const PROCEDURE_CATEGORY = /처치|수술/;

/** 마약류(향정 포함) 성분 일부. 판정용 확정 목록이 아니라 확인 신호용 샘플이다. */
const CONTROLLED_INGREDIENTS =
  /zolpidem|alprazolam|lorazepam|diazepam|clonazepam|triazolam|etizolam|bromazepam|clobazam|midazolam|flunitrazepam|phentermine|phendimetrazine|methylphenidate|oxycodone|hydromorphone|morphine|fentanyl|codeine|pethidine|meperidine|tapentadol|buprenorphine|졸피뎀|알프라졸람|로라제팜|디아제팜|클로나제팜|트리아졸람|에티졸람|펜터민|펜디메트라진|메틸페니데이트|옥시코돈|하이드로모르폰|모르핀|펜타닐|코데인|페치딘|타펜타돌|부프레노르핀/i;

export function classifySurgery(item: Pick<DetailItem, 'category' | 'name'>): SurgeryRecord['level'] | null {
  if (!PROCEDURE_CATEGORY.test(item.category)) return null;
  if (NOT_SURGERY.test(item.name)) return null;
  if (SURGERY_NAME.test(item.name)) return 'surgery';
  // 한글 '…술'로 끝나는 다른 시술은 확인 대상으로만 둔다(재료·처치료는 위에서 걸렀다).
  if (/[가-힣]술(?=$|[[(\s_-])/.test(item.name)) return 'check';
  return null;
}

export function isControlledDrug(rx: Pick<PrescriptionItem, 'drugName' | 'ingredient'>): boolean {
  return CONTROLLED_INGREDIENTS.test(`${rx.ingredient} ${rx.drugName}`);
}

// ── 내부 자료형 ────────────────────────────────────────────────────────

interface Encounter extends BasicVisit {
  kcd: string;
  group: string;
  providerKey: string;
  end: string;
  inpatient: boolean;
}

interface LinkedRx extends PrescriptionItem, Interval {
  groups: string[];
  ingredientKey: string;
  /** 주사제(병원에서 맞는 약). 상시 복용·마약류 판단에서 뺀다. */
  injection: boolean;
  /** 상병을 어떻게 정했는지(보정·추정일 때만) */
  linkNote: string;
}

interface Group {
  key: string;
  encounters: Encounter[];
  details: DetailItem[];
  rx: LinkedRx[];
}

const UNLINKED = 'UNLINKED';

function pkey(provider: string): string {
  return provider.replace(/\s+/g, '');
}

/** 같은 약을 묶는 키: 성분명에서 염(salt)·'(as …)'·띄어쓰기를 뺀다. 성분명이 없으면 약품명. */
export function ingredientKeyOf(rx: Pick<PrescriptionItem, 'ingredient' | 'drugName'>): string {
  const ing = rx.ingredient && rx.ingredient.toLowerCase() !== 'null' ? rx.ingredient : shortDrug(rx.drugName);
  return ing
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*\(as [^)]*\)/g, '')
    .replace(
      / (hydrochloride|dihydrochloride|bisulfate|besylate|citrate|sodium|potassium|calcium|hcl|maleate|mesylate|tartrate|fumarate|succinate|acetate|sulfate|hydrate|monohydrate)\b/g,
      '',
    )
    .replace(/\s+/g, '');
}

/** 주사제: 약품명에 '주사'가 있거나 '…주_(', '…주(' 꼴. */
export function isInjection(rx: Pick<PrescriptionItem, 'drugName'>): boolean {
  return /주사|주(?=[_(\d])|수액/.test(rx.drugName);
}

function shortDrug(name: string): string {
  return (
    name
      .replace(/_\(.*$/, '')
      .replace(/\(.*$/, '')
      .trim() || name
  );
}

// ── 본체 ──────────────────────────────────────────────────────────────

export function evaluateDisclosure(history: HiraHistory, options: DisclosureOptions = {}): DisclosureReport {
  const opt = { ...DEFAULT_DISCLOSURE_OPTIONS, ...stripUndefined(options) };
  const ref = options.referenceDate ?? history.printedOn;
  if (!ref) throw new Error('판정 기준일이 없습니다. referenceDate 를 넣거나 출력일이 있는 PDF 를 주세요.');
  const warnings = [...history.warnings];
  const excluded: ExcludedRecord[] = [];

  // 1) 진료(기본진료정보) — 약국·치과·상병 없음 분리
  const encounters: Encounter[] = [];
  // 날짜|약국 → 약국 청구 주상병. 진료가 없는 상병 묶음의 이름에도 쓴다.
  const pharmacyHint = new Map<string, { group: string; kcd: string; name: string }>();
  for (const v of history.basic) {
    const pharmacy = isPharmacy(v.provider) || v.rawCode.trim() === '$';
    if (pharmacy) {
      if (v.kcd && !isDentalKcd(v.kcd)) {
        pharmacyHint.set(`${v.date}|${pkey(v.provider)}`, {
          group: kcdGroupKey(v.kcd),
          kcd: v.kcd,
          name: v.diseaseName,
        });
      }
      continue;
    }
    if (isDentalProvider(v.provider, v.department) || isDentalKcd(v.kcd)) {
      excluded.push({ reason: '치과 진료', date: v.date, provider: v.provider, text: `${v.rawCode} ${v.diseaseName}` });
      continue;
    }
    if (!v.kcd) {
      warnings.push(
        `기본진료정보 ${v.seq}번(${v.date} ${v.provider}): 상병코드 '${v.rawCode}'를 읽지 못해 판정에서 뺌`,
      );
      continue;
    }
    const inpatient = v.visitType.includes('입원');
    encounters.push({
      ...v,
      kcd: v.kcd,
      group: kcdGroupKey(v.kcd),
      providerKey: pkey(v.provider),
      inpatient,
      end: addDays(v.date, Math.max(1, inpatient ? v.days : 1) - 1),
    });
  }
  const encByDayProvider = new Map<string, Encounter[]>();
  for (const e of encounters) {
    const k = `${e.date}|${e.providerKey}`;
    encByDayProvider.set(k, [...(encByDayProvider.get(k) ?? []), e]);
  }
  // 치과 진료는 그 날·그 기관 단위로만 뺀다(치과 한 번 간 병원의 다른 날 진료까지 버리지 않게).
  // 같은 날 같은 기관에 치과 아닌 진료도 있으면 빼지 않고 그 진료에 붙인다(판정에서 확인)
  const dentalVisits = new Set(
    // 기관·과뿐 아니라 치과 상병(K00~K08)으로 뺀 진료도 같은 기준으로(위 encounters 제외와 맞춘다)
    history.basic
      .filter((v) => isDentalProvider(v.provider, v.department) || isDentalKcd(v.kcd))
      .map((v) => `${v.date}|${pkey(v.provider)}`),
  );
  const dentalOnly = (date: string, provider: string) => {
    const k = `${date}|${pkey(provider)}`;
    return dentalVisits.has(k) && !encByDayProvider.get(k)?.length;
  };

  const groups = new Map<string, Group>();
  const groupOf = (key: string): Group => {
    let g = groups.get(key);
    if (!g) {
      g = { key, encounters: [], details: [], rx: [] };
      groups.set(key, g);
    }
    return g;
  };
  for (const e of encounters) groupOf(e.group).encounters.push(e);

  // 2) 세부진료정보 → 같은 날 같은 기관 진료에 붙인다(약국 조제료는 버림)
  for (const d of history.detail) {
    if (isPharmacy(d.provider)) continue;
    if (dentalOnly(d.date, d.provider)) {
      if (PROCEDURE_CATEGORY.test(d.category))
        excluded.push({ reason: '치과 진료', date: d.date, provider: d.provider, text: d.name });
      continue;
    }
    const encs = encByDayProvider.get(`${d.date}|${pkey(d.provider)}`);
    if (!encs?.length) {
      if (PROCEDURE_CATEGORY.test(d.category) || EXAM_CATEGORY.test(d.category)) {
        warnings.push(
          `세부진료정보 ${d.seq}번(${d.date} ${d.provider} ${d.name}): 같은 날 기본진료정보가 없어 상병을 알 수 없음`,
        );
      }
      // 시술은 상병을 몰라도 버리지 않는다: '상병 미확인'에 두어 수술 질문(S4·E2)이 날짜·수술 여부로 본다
      if (PROCEDURE_CATEGORY.test(d.category)) groupOf(UNLINKED).details.push(d);
      continue;
    }
    for (const gk of new Set(encs.map((e) => e.group))) groupOf(gk).details.push(d);
  }

  // 3) 처방조제정보 → 상병 연결
  //   병원 줄(외래·입원): 같은 날 같은 기관 진료의 상병.
  //   약국 줄(처방조제): 같은 날(없으면 며칠 전) 병원 진료의 상병. 여러 곳이면
  //     약국 청구 주상병 → 병원 쪽 처방에 같은 성분이 있는 곳 → 같은 성분의 이전 연결 순으로 좁힌다.
  //   병원 진료를 못 찾으면 약국 청구 주상병, 그것도 없으면 같은 성분의 이전 연결.
  //   마지막으로, 한 성분이 대부분 한 상병에 연결돼 있으면 소수 연결도 그 상병으로 고친다
  //   (한 처방전에 여러 병의 약이 섞이면 약국 주상병 하나로만 청구되기 때문 — 혈압약이 기관지염으로 붙는 식).
  const rxList: LinkedRx[] = history.prescriptions.map((r) => ({
    ...r,
    start: r.date,
    groups: [],
    end: addDays(r.date, Math.max(1, r.totalDays) - 1),
    ingredientKey: ingredientKeyOf(r),
    injection: isInjection(r),
    linkNote: '',
  }));
  const hospitalRxIndex = new Map<string, LinkedRx[]>(); // 날짜|기관 → 병원 쪽 처방 줄
  for (const r of rxList) {
    if (isPharmacy(r.provider)) continue;
    const k = `${r.date}|${pkey(r.provider)}`;
    hospitalRxIndex.set(k, [...(hospitalRxIndex.get(k) ?? []), r]);
  }
  const DENTAL = '__DENTAL__';
  const pending: LinkedRx[] = []; // 상병을 하나로 못 정한 줄(후보 또는 빈 후보)
  for (const r of rxList) {
    const prov = pkey(r.provider);
    if (!isPharmacy(r.provider)) {
      if (dentalOnly(r.date, r.provider)) {
        excluded.push({ reason: '치과 처방', date: r.date, provider: r.provider, text: shortDrug(r.drugName) });
        r.groups = [DENTAL];
        continue;
      }
      r.groups = [...new Set((encByDayProvider.get(`${r.date}|${prov}`) ?? []).map((e) => e.group))];
      if (r.groups.length !== 1) pending.push(r);
      continue;
    }
    const hint = pharmacyHint.get(`${r.date}|${prov}`);
    let cands: Encounter[] = [];
    let dental = false;
    for (let back = 0; back <= opt.pharmacyLookbackDays && cands.length === 0 && !dental; back++) {
      const day = addDays(r.date, -back);
      cands = encounters.filter((e) => e.date === day);
      dental =
        cands.length === 0 && history.basic.some((v) => v.date === day && isDentalProvider(v.provider, v.department));
    }
    if (dental && !hint) {
      excluded.push({
        reason: '치과 처방(같은 날 치과 진료)',
        date: r.date,
        provider: r.provider,
        text: shortDrug(r.drugName),
      });
      r.groups = [DENTAL];
      continue;
    }
    const candGroups = [...new Set(cands.map((e) => e.group))];
    if (candGroups.length === 1) r.groups = candGroups;
    else if (candGroups.length > 1) {
      if (hint && candGroups.includes(hint.group)) r.groups = [hint.group];
      else {
        const viaHospital = cands.filter((e) =>
          (hospitalRxIndex.get(`${e.date}|${e.providerKey}`) ?? []).some((h) => h.ingredientKey === r.ingredientKey),
        );
        const g2 = [...new Set(viaHospital.map((e) => e.group))];
        r.groups = g2.length >= 1 ? g2 : candGroups;
        if (r.groups.length > 1) pending.push(r);
      }
    } else if (hint) {
      r.groups = [hint.group];
      r.linkNote = '약국 청구 상병으로 연결';
    } else pending.push(r);
  }

  // 성분별로 확실히 연결된 상병의 분포
  const ingredientGroups = (): Map<string, Map<string, number>> => {
    const m = new Map<string, Map<string, number>>();
    for (const r of rxList) {
      if (r.groups.length !== 1 || r.groups[0] === DENTAL || r.groups[0] === UNLINKED) continue;
      const c = m.get(r.ingredientKey) ?? new Map<string, number>();
      c.set(r.groups[0]!, (c.get(r.groups[0]!) ?? 0) + 1);
      m.set(r.ingredientKey, c);
    }
    return m;
  };
  let dist = ingredientGroups();
  for (const r of pending) {
    const counts = dist.get(r.ingredientKey);
    // 후보가 없을 때의 '이전 연결'은 이 처방보다 앞선 확실한 연결에서만 찾는다(뒤에 생긴 진단을 앞 처방에 붙이지 않게)
    const known =
      r.groups.length === 0
        ? [
            ...new Set(
              rxList
                .filter(
                  (x) =>
                    x.ingredientKey === r.ingredientKey &&
                    x.date < r.date &&
                    x.groups.length === 1 &&
                    x.groups[0] !== DENTAL &&
                    x.groups[0] !== UNLINKED,
                )
                .map((x) => x.groups[0]!),
            ),
          ]
        : counts
          ? [...counts.keys()]
          : [];
    const narrowed = r.groups.length ? r.groups.filter((g) => known.includes(g)) : known;
    if (narrowed.length === 1) {
      if (r.groups.length === 0) r.linkNote = '같은 날 진료가 없어 같은 성분의 이전 처방 상병으로 연결';
      r.groups = narrowed;
    } else if (r.groups.length > 1) {
      warnings.push(
        `처방 ${r.date} ${r.provider} ${shortDrug(r.drugName)}: 같은 날 진료가 여러 곳이라 상병을 하나로 정하지 못함(${r.groups.join(', ')} 모두에 붙임)`,
      );
    }
    if (r.groups.length === 0) r.groups = [UNLINKED];
  }
  // 다수 상병으로 보정
  dist = ingredientGroups();
  for (const r of rxList) {
    // 상병 미확인은 보정하지 않는다 — 뒤에 생긴 진단을 앞 처방에 붙이지 않는 규칙(위)을 다수결이 되돌리지 않게
    if (r.groups.length !== 1 || r.groups[0] === DENTAL || r.groups[0] === UNLINKED) continue;
    const counts = dist.get(r.ingredientKey);
    if (!counts) continue;
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (top !== r.groups[0] && n >= 3 && n / total >= 0.7) {
      r.linkNote = `${r.groups[0]} 로 청구됐으나 같은 성분 처방 ${n}/${total}건이 ${top} 이라 ${top} 으로 봄`;
      r.groups = [top];
    }
  }
  for (const r of rxList) {
    if (r.groups[0] === DENTAL) continue;
    for (const g of r.groups) groupOf(g).rx.push(r);
  }
  const unlinked = groups.get(UNLINKED);
  if (unlinked?.rx.length) warnings.push(`상병을 찾지 못한 처방 ${unlinked.rx.length}건 — '상병 미확인'으로 따로 묶음`);
  const corrected = rxList.filter((r) => r.linkNote.includes('으로 봄')).length;
  if (corrected)
    warnings.push(
      `약국 청구 상병과 달리 성분 기준으로 상병을 고친 처방 ${corrected}건(한 처방전에 여러 병의 약이 섞인 경우)`,
    );

  // 4) 상병 묶음별 요약
  const hintNames = new Map([...pharmacyHint.values()].map((h) => [h.group, h] as const));
  const diseases = [...groups.values()]
    .map((g) => summarize(g, opt, hintNames))
    .sort((a, b) => b.lastDate.localeCompare(a.lastDate));
  const byKey = new Map(diseases.map((d) => [d.groupKey, d]));

  const allDates = [
    ...history.basic.map((v) => v.date),
    ...history.detail.map((d) => d.date),
    ...history.prescriptions.map((r) => r.date),
  ].sort();
  const dataFrom = allDates[0] ?? null;
  const dataTo = allDates[allDates.length - 1] ?? null;
  const lagDays = dataTo ? daysBetween(dataTo, ref) : 0;
  const lagNote =
    dataTo && lagDays > 30
      ? `자료의 마지막 날(${dataTo})이 기준일보다 ${lagDays}일 앞선다. 최근 진료는 아직 청구·반영되지 않았을 수 있으니 3개월 이내 질문은 고객에게 꼭 확인한다.`
      : null;
  if (lagNote) warnings.push(lagNote);
  if (dataTo && dataTo > ref) warnings.push(`기준일(${ref}) 뒤의 기록이 있다(${dataTo}까지). 기준일을 확인한다.`);

  const ctx: Ctx = { ref, opt, diseases, byKey, groups, rxList, dataFrom, dataTo, lagNote };
  const standard = [s1(ctx), s2(ctx), s3(ctx), s4(ctx)];
  const simplified = [e1(ctx), e2(ctx), e3(ctx)];

  return { referenceDate: ref, dataFrom, dataTo, standard, simplified, diseases, excluded, warnings, options: opt };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function summarize(
  g: Group,
  opt: Required<Omit<DisclosureOptions, 'referenceDate'>>,
  hintNames: ReadonlyMap<string, { kcd: string; name: string }>,
): DiseaseSummary {
  const encs = [...g.encounters].sort((a, b) => a.date.localeCompare(b.date));
  const latest = encs[encs.length - 1];
  const kcds = [...new Set(encs.map((e) => e.kcd))];
  const surgeries: SurgeryRecord[] = [];
  const examMap = new Map<string, { date: string; provider: string; names: string[] }>();
  for (const d of g.details) {
    const level = classifySurgery(d);
    if (level) surgeries.push({ date: d.date, provider: d.provider, name: d.name, level });
    if (EXAM_CATEGORY.test(d.category)) {
      const k = `${d.date}|${pkey(d.provider)}`;
      const ex = examMap.get(k) ?? { date: d.date, provider: d.provider, names: [] };
      ex.names.push(d.name);
      examMap.set(k, ex);
    }
  }
  // 성분별 연속 투약
  const byIngredient = new Map<string, LinkedRx[]>();
  for (const r of g.rx.filter((x) => !x.injection))
    byIngredient.set(r.ingredientKey, [...(byIngredient.get(r.ingredientKey) ?? []), r]);
  const medications: MedicationCourse[] = [];
  for (const [ingredient, list] of byIngredient) {
    for (const c of chainIntervals(
      list.map((r) => ({ start: r.date, end: r.end })),
      opt.continuityGapDays,
    )) {
      const names = list.filter((r) => overlaps(r, c)).map((r) => shortDrug(r.drugName));
      medications.push({ ...c, ingredient, drugNames: [...new Set(names)] });
    }
  }
  medications.sort((a, b) => b.coveredDays - a.coveredDays);
  const dates = [...encs.map((e) => e.date), ...g.rx.map((r) => r.date), ...surgeries.map((x) => x.date)].sort();
  const hinted = hintNames.get(g.key);
  const diseaseName = g.key === UNLINKED ? '상병 미확인(처방·시술)' : (latest?.diseaseName ?? hinted?.name ?? '');
  const kcd = latest?.kcd ?? hinted?.kcd ?? g.key;
  const summary: DiseaseSummary = {
    groupKey: g.key,
    kcd,
    kcds,
    diseaseName,
    firstDate: dates[0] ?? '',
    lastDate: dates[dates.length - 1] ?? '',
    providers: [...new Set(encs.map((e) => e.provider))],
    outpatientVisits: encs.filter((e) => !e.inpatient).length,
    inpatientStays: encs.filter((e) => e.inpatient).map((e) => ({ date: e.date, days: e.days, provider: e.provider })),
    surgeries,
    exams: [...examMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    medications,
    visits: encs.map((e) => ({ date: e.date, provider: e.provider })),
    majorDisease: majorDiseaseOf(g.key === UNLINKED ? null : kcd)?.label ?? null,
    line: '',
  };
  summary.line = diseaseLine(summary);
  return summary;
}

export function diseaseLine(d: DiseaseSummary): string {
  const parts = [`${d.kcd} ${d.diseaseName}`.trim(), `${d.firstDate}~${d.lastDate}`];
  const care = [`통원 ${d.outpatientVisits}회`];
  if (d.inpatientStays.length) care.push(`입원 ${d.inpatientStays.map((s) => `${s.days}일`).join('·')}`);
  const surg = d.surgeries.filter((s) => s.level === 'surgery');
  care.push(surg.length ? `수술 ${surg.map((s) => `${s.date} ${s.name}`).join(', ')}` : '수술 없음');
  parts.push(care.join(' · '));
  const longest = d.medications[0];
  if (longest)
    parts.push(
      `최장 연속 투약 ${longest.coveredDays}일(${longest.drugNames[0] ?? longest.ingredient}, ${longest.start}~${longest.end})`,
    );
  return parts.join(' | ');
}

// ── 질문별 판정 ─────────────────────────────────────────────────────────

interface Ctx {
  ref: string;
  opt: Required<Omit<DisclosureOptions, 'referenceDate'>>;
  diseases: DiseaseSummary[];
  byKey: Map<string, DiseaseSummary>;
  groups: Map<string, Group>;
  rxList: LinkedRx[];
  dataFrom: string | null;
  dataTo: string | null;
  /** 자료가 기준일보다 한참 앞서 끝날 때의 안내 */
  lagNote: string | null;
}

function finding(d: DiseaseSummary, verdict: Verdict, reasons: string[]): Finding {
  return { groupKey: d.groupKey, kcd: d.kcd, diseaseName: d.diseaseName, verdict, reasons };
}

function question(
  id: QuestionResult['id'],
  product: QuestionResult['product'],
  label: string,
  from: string,
  to: string,
  findings: Finding[],
  notes: string[] = [],
): QuestionResult {
  const answer = findings.some((f) => f.verdict === 'disclose')
    ? '예'
    : findings.some((f) => f.verdict === 'check')
      ? '확인 필요'
      : '아니오';
  const order: Record<Verdict, number> = { disclose: 0, check: 1, skip: 2 };
  findings.sort((a, b) => order[a.verdict] - order[b.verdict]);
  return { id, product, label, from, to, answer, findings, notes };
}

function coverageNote(ctx: Ctx, from: string): string[] {
  return ctx.dataFrom && ctx.dataFrom > from
    ? [`자료가 ${ctx.dataFrom}부터 있어 ${from}~${ctx.dataFrom} 사이는 고객에게 확인해야 함`]
    : [];
}

function visitsIn(g: Group, w: Interval): Encounter[] {
  return g.encounters.filter((e) => overlaps({ start: e.date, end: e.end }, w));
}

function fmtVisits(list: Encounter[], max = 4): string {
  const s = [...list].sort((a, b) => b.date.localeCompare(a.date));
  const head = s.slice(0, max).map((e) => `${e.date} ${e.provider}${e.inpatient ? `(입원 ${e.days}일)` : ''}`);
  return head.join(', ') + (s.length > max ? ` 외 ${s.length - max}회` : '');
}

/** 같은 기관에서 검사 후 retestWindowDays 안에 다른 날 다시 검사한 경우. */
function retests(g: DiseaseSummary, w: Interval, windowDays: number): string[] {
  const out: string[] = [];
  const exams = g.exams.filter((x) => x.date >= w.start && x.date <= w.end);
  for (let i = 1; i < exams.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = exams[j]!;
      const b = exams[i]!;
      const gap = daysBetween(a.date, b.date);
      if (pkey(a.provider) === pkey(b.provider) && gap > 0 && gap <= windowDays) {
        out.push(
          `${a.date} 검사(${a.names.slice(0, 2).join(', ')}) 후 ${b.date} 추가검사(${b.names.slice(0, 3).join(', ')}) — ${b.provider}`,
        );
        break;
      }
    }
  }
  return out;
}

function s1(ctx: Ctx): QuestionResult {
  const w = { start: addMonths(ctx.ref, -3), end: ctx.ref };
  const findings: Finding[] = [];
  for (const d of ctx.diseases) {
    const g = ctx.groups.get(d.groupKey)!;
    const reasons: string[] = [];
    const vs = visitsIn(g, w);
    if (vs.length) reasons.push(`진료 ${fmtVisits(vs)}`);
    const surg = d.surgeries.filter((s) => s.date >= w.start && s.date <= w.end);
    // 수술로 확정한 시술과 수술인지 모를 시술을 나눈다(후자만으로는 '예'가 아니라 확인)
    const sure = surg.filter((s) => s.level === 'surgery');
    const unsure = surg.filter((s) => s.level !== 'surgery');
    if (sure.length) reasons.push(`수술 ${sure.map((s) => `${s.date} ${s.name}`).join(', ')}`);
    if (unsure.length) reasons.push(`수술 여부 확인 ${unsure.map((s) => `${s.date} ${s.name}`).join(', ')}`);
    const meds = g.rx.filter((r) => !r.injection && overlaps(r, w));
    if (meds.length) {
      const last = [...meds].sort((a, b) => b.end.localeCompare(a.end))[0]!;
      const names = [...new Set(meds.map((r) => shortDrug(r.drugName)))];
      const guessed = meds.find((r) => r.linkNote);
      reasons.push(
        `투약 ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` 외 ${names.length - 3}종` : ''} (처방상 복용 끝 ${last.end})${guessed ? ` — 상병 연결: ${guessed.linkNote}` : ''}`,
      );
    }
    if (reasons.length)
      findings.push(finding(d, vs.length || sure.length || meds.length ? 'disclose' : 'check', reasons));
  }
  return question('S1', '표준체', '3개월 이내 질병확정·의심소견, 치료, 입원, 수술, 투약', w.start, w.end, findings, [
    '의심소견(진단 확정 전 소견)은 자료에 나오지 않는다. 고객에게 확인한다.',
    ...(ctx.lagNote ? [ctx.lagNote] : []),
  ]);
}

function s2(ctx: Ctx): QuestionResult {
  const from = addDays(ctx.ref, -ctx.opt.chronicGapDays);
  const findings = new Map<string, Finding>();
  const add = (gk: string, verdict: Verdict, reason: string) => {
    const d = ctx.byKey.get(gk);
    if (!d) return;
    const f = findings.get(gk) ?? finding(d, verdict, []);
    if (verdict === 'disclose') f.verdict = 'disclose';
    f.reasons.push(reason);
    findings.set(gk, f);
  };
  // 성분별(상병 무관) 연속 투약
  const byIng = new Map<string, LinkedRx[]>();
  // 기준일 뒤에 시작한 처방은 아직 먹지 않은 약이다(기준일 전에 시작해 넘어가는 처방은 둔다)
  for (const r of ctx.rxList) {
    if (r.groups[0] === '__DENTAL__' || r.injection || r.date > ctx.ref) continue;
    byIng.set(r.ingredientKey, [...(byIng.get(r.ingredientKey) ?? []), r]);
  }
  for (const [ing, list] of byIng) {
    const chains = chainIntervals(
      list.map((r) => ({ start: r.date, end: r.end })),
      ctx.opt.chronicGapDays,
    );
    const last = chains[chains.length - 1];
    // 자료가 끝날 때까지 이어진 처방은 그 뒤 청구가 아직 안 보이는 것일 수 있어 끊긴 것으로 보지 않는다.
    const reachesDataEnd = !!last && !!ctx.dataTo && last.end >= ctx.dataTo;
    if (!last || (last.end < from && !reachesDataEnd) || last.coveredDays < ctx.opt.chronicMinDays) continue;
    const name = shortDrug(list[list.length - 1]!.drugName);
    const current = last.end >= ctx.ref;
    const status = current
      ? `기준일에도 복용 중(처방상 ${last.end}까지)`
      : reachesDataEnd
        ? `처방분이 ${last.end}에 끝나지만 자료가 ${ctx.dataTo}까지라 그 뒤 처방은 안 보임 — 계속 복용 중일 가능성이 큼`
        : `마지막 처방분 ${last.end}에 끝남`;
    const reason = `${name}(${ing}) ${last.start}부터 약 ${last.coveredDays}일 계속 처방, ${status}`;
    const gks = new Set(list.filter((r) => overlaps(r, last)).flatMap((r) => r.groups));
    for (const gk of gks) add(gk, current || reachesDataEnd ? 'disclose' : 'check', reason);
  }
  // 마약류 의심 성분(최근 1년)
  const yearAgo = addMonths(ctx.ref, -12);
  for (const r of ctx.rxList) {
    if (r.groups[0] === '__DENTAL__' || r.injection || r.end < yearAgo || r.date > ctx.ref || !isControlledDrug(r))
      continue;
    for (const gk of r.groups)
      add(gk, 'check', `마약류 의심 성분 ${shortDrug(r.drugName)} ${r.date} ${r.totalDays}일 처방 — 성분 확인`);
  }
  return question(
    'S2',
    '표준체',
    '마약 또는 약물 상시 복용',
    from,
    ctx.ref,
    [...findings.values()],
    [
      `상시 복용: 같은 성분을 ${ctx.opt.chronicGapDays}일 넘게 끊지 않고 ${ctx.opt.chronicMinDays}일 이상 처방받았고, 기준일 전 ${ctx.opt.chronicGapDays}일 안까지 이어진 경우.`,
      '마약류 성분 목록은 일부 샘플이다(미검증). 병원에서 맞은 주사제(진정 내시경 등)는 복용이 아니므로 보지 않는다.',
    ],
  );
}

function s3(ctx: Ctx): QuestionResult {
  const w = { start: addMonths(ctx.ref, -12), end: ctx.ref };
  const findings: Finding[] = [];
  for (const d of ctx.diseases) {
    const rs = retests(d, w, ctx.opt.retestWindowDays);
    if (rs.length) findings.push(finding(d, 'check', rs));
  }
  return question('S3', '표준체', '1년 이내 진찰·검사 후 추가검사(재검사)', w.start, w.end, findings, [
    `같은 기관에서 검사한 뒤 ${ctx.opt.retestWindowDays}일 안에 다른 날 다시 검사한 경우를 추가검사로 의심한다. 정기 검사인지, 의사 소견으로 받은 추가검사인지는 고객에게 확인한다.`,
    '진찰만 받고 다른 기관에서 검사한 경우는 잡지 못한다.',
  ]);
}

function s4(ctx: Ctx): QuestionResult {
  const w = { start: addMonths(ctx.ref, -60), end: ctx.ref };
  const findings: Finding[] = [];
  for (const d of ctx.diseases) {
    const reasons: string[] = [];
    const state: { verdict: Verdict | null } = { verdict: null };
    const mark = (v: Verdict, r: string) => {
      reasons.push(r);
      if (v === 'disclose' || state.verdict === null) state.verdict = v;
    };
    // 기간 양끝을 모두 본다(기준일 뒤의 입원·수술은 넣지 않는다, 기준일 당일은 넣는다)
    const inW = (date: string) => date >= w.start && date <= w.end;
    for (const s of d.inpatientStays.filter((s) => inW(s.date))) {
      if (s.days >= ctx.opt.inpatientMinDays) mark('disclose', `입원 ${s.date} ${s.days}일(${s.provider})`);
      else mark('check', `입원 ${s.date} ${s.days}일 — 기준 ${ctx.opt.inpatientMinDays}일 미만, 상품 기준 확인`);
    }
    for (const s of d.surgeries.filter((s) => inW(s.date))) {
      mark(
        s.level === 'surgery' ? 'disclose' : 'check',
        `${s.level === 'surgery' ? '수술' : '수술 여부 확인'} ${s.date} ${s.name}(${s.provider})`,
      );
    }
    // 계속 7일 이상 치료 = 같은 병(KCD 앞 3자리)으로 병원 진료를 받은 횟수(2026-11-29 사용자 기준). 처방 일수는 30일 투약에서만 센다.
    const treated = d.visits.filter((v) => v.date >= w.start && v.date <= w.end);
    if (treated.length >= 7)
      mark('disclose', `계속 치료 ${treated.length}회(${treated[0]!.date}~${treated[treated.length - 1]!.date})`);
    // 처방 기간을 질문 기간 안으로 잘라 이어 본다(기간 밖 날짜까지 세면 30일 기준을 잘못 넘는다)
    const g = ctx.groups.get(d.groupKey)!;
    const byIng = new Map<string, LinkedRx[]>();
    for (const r of g.rx.filter((x) => !x.injection))
      byIng.set(r.ingredientKey, [...(byIng.get(r.ingredientKey) ?? []), r]);
    const med = [...byIng.values()]
      .flatMap((list) =>
        chainIntervals(
          list
            .map((r) => ({ start: r.date < w.start ? w.start : r.date, end: r.end > w.end ? w.end : r.end }))
            .filter((x) => x.start <= x.end),
          ctx.opt.continuityGapDays,
        ).map((c) => ({
          ...c,
          drugNames: [...new Set(list.filter((r) => overlaps(r, c)).map((r) => shortDrug(r.drugName)))],
        })),
      )
      .filter((m) => m.coveredDays >= 30)
      .sort((a, b) => b.coveredDays - a.coveredDays)[0];
    if (med)
      mark(
        'disclose',
        `계속 투약 ${med.coveredDays}일(${med.drugNames.slice(0, 2).join(', ')}, ${med.start}~${med.end})`,
      );
    if (state.verdict) findings.push(finding(d, state.verdict, reasons));
  }
  return question(
    'S4',
    '표준체',
    `5년 이내 입원${ctx.opt.inpatientMinDays > 1 ? `(${ctx.opt.inpatientMinDays}일 이상)` : ''}·수술(제왕절개 포함)·계속 7일 이상 치료·계속 30일 이상 투약`,
    w.start,
    w.end,
    findings,
    [
      ...coverageNote(ctx, w.start),
      "'계속 7일 이상 치료'는 같은 병(KCD 앞 3자리)으로 병원 진료를 받은 횟수로 셌다. 처방 일수는 '계속 30일 투약'에서만 센다.",
    ],
  );
}

function e1(ctx: Ctx): QuestionResult {
  const w = { start: addMonths(ctx.ref, -3), end: ctx.ref };
  const findings: Finding[] = [];
  for (const d of ctx.diseases) {
    // 상병 미확인 묶음은 진단 판정(첫 진단·재검사)은 못 하지만 수술은 E2 처럼 본다
    const unlinked = d.groupKey === UNLINKED;
    const g = ctx.groups.get(d.groupKey)!;
    const vs = unlinked ? [] : visitsIn(g, w);
    const surg = d.surgeries.filter((s) => s.date >= w.start && s.date <= w.end);
    const rts = unlinked ? [] : retests(d, w, ctx.opt.retestWindowDays);
    if (!vs.length && !surg.length && !rts.length) continue;
    const reasons: string[] = [];
    let verdict: Verdict = 'skip';
    const inp = vs.filter((e) => e.inpatient);
    if (inp.length) {
      verdict = 'disclose';
      reasons.push(`입원 ${fmtVisits(inp)}`);
    }
    for (const s of surg) {
      if (s.level === 'surgery') verdict = 'disclose';
      else if (verdict === 'skip') verdict = 'check';
      reasons.push(`${s.level === 'surgery' ? '수술' : '수술 여부 확인'} ${s.date} ${s.name}`);
    }
    if (rts.length) {
      if (verdict === 'skip') verdict = 'check';
      reasons.push(...rts.map((r) => `추가검사 의심: ${r}`));
    }
    const first = unlinked ? undefined : [...g.encounters].sort((a, b) => a.date.localeCompare(b.date))[0];
    if (first && first.date >= w.start && ctx.dataFrom && ctx.dataFrom >= w.start) {
      // 자료가 질문 기간 안에서 시작하면 '자료상 첫 진료'가 처음 진단인지 알 수 없다(그 전 진료가 안 보일 뿐일 수 있다)
      if (verdict === 'skip') verdict = 'check';
      reasons.push(
        `${first.date} ${first.provider} 진료가 자료상 처음이지만 자료가 ${ctx.dataFrom}부터라 그 전 진료를 알 수 없음 — 처음 진단인지 확인`,
      );
    } else if (first && first.date >= w.start) {
      verdict = 'disclose';
      reasons.push(`3개월 안에 처음 진단(의심 포함): ${first.date} ${first.provider}`);
    } else if (vs.length && first) {
      const before = g.encounters.filter((e) => e.date < w.start).sort((a, b) => b.date.localeCompare(a.date))[0]!;
      const firstIn = [...vs].sort((a, b) => a.date.localeCompare(b.date))[0]!;
      const gap = daysBetween(before.end, firstIn.date);
      if (gap > 365) {
        if (verdict === 'skip') verdict = 'check';
        reasons.push(
          `${firstIn.date} 진료 전 마지막 진료가 ${before.date}(${gap}일 전) — 오랜만의 진료라 재진단인지 확인`,
        );
      } else {
        reasons.push(`${fmtVisits(vs, 2)} — ${first.date}부터 다니던 같은 병의 진료(재진단 아님, 간편 고지 대상 아님)`);
      }
    }
    findings.push(finding(d, verdict, reasons));
  }
  return question(
    'E1',
    '간편체',
    '3개월 이내 입원·수술·추가검사(재검사)·필요소견·질병확정/의심진단',
    w.start,
    w.end,
    findings,
    [
      '입원·수술 필요 소견은 자료에 나오지 않는다. 고객에게 확인한다.',
      '이전부터 같은 병(KCD 앞 3자리)으로 다니던 진료는 재진단이 아니므로 고지하지 않는다.',
      ...(ctx.lagNote ? [ctx.lagNote] : []),
    ],
  );
}

function e2(ctx: Ctx): QuestionResult {
  const w = { start: addMonths(ctx.ref, -120), end: ctx.ref };
  const findings: Finding[] = [];
  for (const d of ctx.diseases) {
    const reasons: string[] = [];
    let verdict: Verdict | null = null;
    const inW = (date: string) => date >= w.start && date <= w.end; // 기준일 뒤 기록은 넣지 않는다
    for (const s of d.inpatientStays.filter((s) => inW(s.date))) {
      verdict = 'disclose';
      reasons.push(`입원 ${s.date} ${s.days}일(${s.provider})`);
    }
    for (const s of d.surgeries.filter((s) => inW(s.date))) {
      if (s.level === 'surgery') verdict = 'disclose';
      else verdict ??= 'check';
      reasons.push(`${s.level === 'surgery' ? '수술' : '수술 여부 확인'} ${s.date} ${s.name}(${s.provider})`);
    }
    if (verdict) findings.push(finding(d, verdict, reasons));
  }
  return question('E2', '간편체', '10년 이내 입원·수술(제왕절개 포함)', w.start, w.end, findings, [
    ...coverageNote(ctx, w.start),
    '심평원 진료정보는 최근 5년치만 나온다. 그 이전 입원·수술은 고객에게 확인한다.',
  ]);
}

function e3(ctx: Ctx): QuestionResult {
  const w = { start: addMonths(ctx.ref, -60), end: ctx.ref };
  const findings: Finding[] = [];
  for (const d of ctx.diseases) {
    if (d.groupKey === UNLINKED) continue;
    const g = ctx.groups.get(d.groupKey)!;
    const vs = visitsIn(g, w);
    // 묶음의 최근 코드가 아니라 기간 안 각 진료의 코드로 본다(K74.6 진료 뒤 K74.0 진료가 오면 최근 코드만으로는 놓친다)
    const majorVisits = vs.filter((e) => majorDiseaseOf(e.kcd));
    // 처방만 있는 경우는 그 처방이 붙은 묶음의 대표 코드(주요 질환일 때)로 본다
    const meds = d.majorDisease ? g.rx.filter((r) => overlaps(r, w)) : [];
    if (!majorVisits.length && !meds.length) continue;
    const label = majorVisits.length ? majorDiseaseOf(majorVisits[0]!.kcd)!.label : d.majorDisease!;
    const codes = majorVisits.length ? [...new Set(majorVisits.map((e) => e.kcd))] : [d.kcd];
    findings.push(
      finding(d, 'disclose', [
        `${label}(${codes.join(', ')}) 진료 ${majorVisits.length}회, 최초 ${d.firstDate}, 최근 ${d.lastDate}`,
      ]),
    );
  }
  return question(
    'E3',
    '간편체',
    '5년 이내 암·협심증·심근경색·심장판막증·간경화증·뇌졸중(뇌경색·뇌출혈)',
    w.start,
    w.end,
    findings,
    [
      ...coverageNote(ctx, w.start),
      '질병 범위(KCD): 암 C00–C97·D00–D09, 협심증 I20, 심근경색 I21–I23·I25.2, 심장판막증 I05–I08·I34–I39, 간경화 K70.3·K71.7·K74.3–K74.6, 뇌출혈 I60–I62, 뇌경색 I63, 뇌졸중 I64·I69. 상품마다 범위가 다를 수 있다.',
    ],
  );
}
