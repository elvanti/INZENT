// CODEF 심평원 "내 진료정보" 응답 → 고지의무 입력(HiraHistory)과 미청구 판정 입력.
// PDF 와 같은 모양(HiraHistory)으로 먼저 바꾸고, 미청구는 PDF 와 같은 id·시술 합치기 규칙(fromHira)을 쓴다.
import { normalizeHiraCode } from '../../hira-disclosure/kcd.js';
import type { BasicVisit, DetailItem, HiraHistory, PrescriptionItem } from '../../hira-disclosure/types.js';
import type { SilsonGrade } from '../../silson/index.js';
import type { MedicalProcedure, MedicalVisit } from '../domain/types.js';
import { amount, isoDate } from './codef-common.js';
import { fromHira } from './hira-pdf.js';

type Row = Record<string, unknown>;
export interface CodefHiraData {
  resBasicTreatList?: {
    resTreatStartDate: string;
    resHospitalName: string;
    resDepartment?: string;
    resTreatType: string;
    resDiseaseCode?: string;
    resDiseaseName?: string;
    resVisitDays: string;
    resTotalAmount: string;
    resPublicCharge: string;
    resDeductibleAmt: string;
  }[];
  resDetailTreatList?: {
    resTreatStartDate: string;
    resHospitalName: string;
    resTreatType?: string;
    resCodeName?: string;
  }[];
  /** 처방조제. 필드 이름은 데모로 확인한다(spec §10) — 아래 pick 이 후보 이름을 받아들인다 */
  resPrescribeDrugList?: Row[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
/** 후보 키 중 처음 값이 있는 것 */
const pick = (r: Row | null | undefined, ...keys: string[]): string => {
  for (const k of keys) {
    const v = str(r?.[k]);
    if (v) return v;
  }
  return '';
};
const dateOf = (s: string): string | null => (/^\d{8}$/.test(s) ? isoDate(s) : null);
const NAME_PREFIX = /^\((양방|한방)\)\s*/;

const listOf = (data: CodefHiraData | CodefHiraData[] | null | undefined): CodefHiraData[] =>
  (Array.isArray(data) ? data : [data]).filter((d): d is CodefHiraData => d != null);

/** HiraHistory + 기본진료 줄마다 본인부담금(resDeductibleAmt, 미청구 실손 계산용). 날짜를 못 읽는 줄은 빼고 경고에 남긴다 */
function convert(data: CodefHiraData | CodefHiraData[] | null | undefined): {
  history: HiraHistory;
  covered: (number | null)[];
} {
  const basic: BasicVisit[] = [];
  const covered: (number | null)[] = [];
  const detail: DetailItem[] = [];
  const prescriptions: PrescriptionItem[] = [];
  const warnings: string[] = [];

  for (const d of listOf(data)) {
    for (const r of (d.resBasicTreatList ?? []) as unknown as Row[]) {
      const date = dateOf(pick(r, 'resTreatStartDate'));
      if (!date) {
        warnings.push(`기본진료 날짜를 읽지 못해 뺌('${pick(r, 'resTreatStartDate')}')`);
        continue;
      }
      const rawCode = pick(r, 'resDiseaseCode');
      const nameRaw = pick(r, 'resDiseaseName');
      const { kcd, medicine } = normalizeHiraCode(rawCode);
      const prefix = NAME_PREFIX.exec(nameRaw);
      const days = amount(pick(r, 'resVisitDays'));
      basic.push({
        seq: basic.length + 1,
        date,
        provider: pick(r, 'resHospitalName'),
        department: pick(r, 'resDepartment'),
        visitType: pick(r, 'resTreatType'),
        rawCode,
        kcd,
        diseaseName: nameRaw.replace(NAME_PREFIX, ''),
        medicine: medicine || ((prefix?.[1] as '양방' | '한방' | undefined) ?? ''),
        days: days || 1,
        totalCost: amount(pick(r, 'resTotalAmount')),
      });
      covered.push(amount(pick(r, 'resDeductibleAmt')));
    }
    for (const r of (d.resDetailTreatList ?? []) as unknown as Row[]) {
      const date = dateOf(pick(r, 'resTreatStartDate'));
      if (!date) continue;
      detail.push({
        seq: detail.length + 1,
        date,
        provider: pick(r, 'resHospitalName'),
        category: pick(r, 'resTreatType'),
        name: pick(r, 'resCodeName'),
        dose: '',
        timesPerDay: '',
        totalDays: null,
      });
    }
    for (const r of d.resPrescribeDrugList ?? []) {
      const date = dateOf(pick(r, 'resTreatStartDate', 'resPrescribeDate', 'resManufactureDate'));
      if (!date) continue;
      prescriptions.push({
        seq: prescriptions.length + 1,
        date,
        provider: pick(r, 'resHospitalName', 'resPrescribeOrg'),
        dispenseType: pick(r, 'resTreatType', 'resPrescribeType'),
        drugName: pick(r, 'resDrugName', 'resPrescribeDrugName'),
        ingredient: pick(r, 'resIngredients', 'resPrescribeDrugEffect'),
        dose: pick(r, 'resOneDose'),
        timesPerDay: pick(r, 'resDailyDosesNumber'),
        totalDays: amount(pick(r, 'resTotalDosingdays', 'resPrescribeDays')) ?? 0,
      });
    }
  }
  return { history: { basic, detail, prescriptions, summary: [], printedOn: null, warnings }, covered };
}

/** 고지의무 판정 입력(evaluateDisclosure). 출력일이 없어 기준일은 호출하는 쪽이 정한다 */
export function codefHiraHistory(data: CodefHiraData | CodefHiraData[] | null | undefined): HiraHistory {
  return convert(data).history;
}

/**
 * 기관 등급. CODEF 응답에 종별이 없어 이름으로 정한다(2026-12-08 사용자 결정).
 * 이름이 '의원'으로 끝나면 의원, 그 밖(병원·종합병원·보건소 등)은 공제가 가장 큰 상급종합 기준으로 둔다.
 * 실제 공제가 이보다 크지 않으므로 예상액이 부풀지 않는다(받을 수 없는 건을 받을 수 있다고 하지 않는다).
 */
export function gradeFromName(provider: string): SilsonGrade {
  return /의원$/.test(provider.replace(/\s+/g, '')) ? 'clinic' : 'tertiary';
}

export function fromCodefHira(
  data: CodefHiraData | CodefHiraData[] | null | undefined,
  range: { from: string; to: string },
): { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } } {
  const { history, covered } = convert(data);
  const { visits, procedures } = fromHira(history);
  return {
    // fromHira 는 입력 순서를 그대로 유지하므로 같은 순번의 본인부담금을 붙인다.
    visits: visits.map((v, i) => ({
      ...v,
      source: 'hira' as const,
      providerGrade: gradeFromName(v.provider),
      coveredSelfPay: covered[i] ?? null,
    })),
    procedures,
    dataRange: { from: range.from, to: range.to },
  };
}
