// CODEF 심평원 "내 진료정보" 응답 → 미청구 판정 입력. PDF 와 같은 id·시술 합치기 규칙을 쓰려고 HiraHistory 로 바꿔 fromHira 에 넘긴다.
import { normalizeHiraCode } from '../../hira-disclosure/kcd.js';
import type { BasicVisit, DetailItem, HiraHistory } from '../../hira-disclosure/types.js';
import type { MedicalProcedure, MedicalVisit } from '../domain/types.js';
import { fromHira } from './hira-pdf.js';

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
  resPrescribeDrugList?: unknown[];
}

/** '20250310' → '2025-03-10' */
const isoDate = (s: string): string => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/** '3,000,000' → 3000000. 빈 값·숫자가 아닌 값은 null. */
function amount(s: string): number | null {
  const t = s.replace(/[,\s]/g, '');
  return /^\d+$/.test(t) ? Number(t) : null;
}

export function fromCodefHira(
  data: CodefHiraData | CodefHiraData[],
  range: { from: string; to: string },
): { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } } {
  const list = Array.isArray(data) ? data : [data];
  const basic: BasicVisit[] = [];
  const covered: (number | null)[] = [];
  const detail: DetailItem[] = [];

  for (const d of list) {
    for (const r of d.resBasicTreatList ?? []) {
      const { kcd } = normalizeHiraCode(r.resDiseaseCode ?? '');
      basic.push({
        seq: basic.length + 1,
        date: isoDate(r.resTreatStartDate),
        provider: r.resHospitalName,
        department: r.resDepartment ?? '',
        visitType: r.resTreatType,
        rawCode: r.resDiseaseCode ?? '',
        kcd,
        diseaseName: r.resDiseaseName ?? '',
        medicine: '',
        days: Number(r.resVisitDays) || 0,
        totalCost: amount(r.resTotalAmount),
      });
      covered.push(amount(r.resDeductibleAmt));
    }
    for (const r of d.resDetailTreatList ?? []) {
      detail.push({
        seq: detail.length + 1,
        date: isoDate(r.resTreatStartDate),
        provider: r.resHospitalName,
        category: r.resTreatType ?? '',
        name: r.resCodeName ?? '',
        dose: '',
        timesPerDay: '',
        totalDays: null,
      });
    }
  }

  const history: HiraHistory = { basic, detail, prescriptions: [], summary: [], printedOn: null, warnings: [] };
  const { visits, procedures } = fromHira(history);
  return {
    // fromHira 는 입력 순서를 그대로 유지하므로 같은 순번의 본인부담금을 붙인다.
    visits: visits.map((v, i) => ({ ...v, source: 'hira' as const, coveredSelfPay: covered[i] ?? null })),
    procedures,
    dataRange: { from: range.from, to: range.to },
  };
}
