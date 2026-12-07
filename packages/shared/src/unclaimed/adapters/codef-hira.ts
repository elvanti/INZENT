// CODEF 심평원 "내 진료정보" 응답 → 미청구 판정 입력. PDF 와 같은 id·시술 합치기 규칙을 쓰려고 HiraHistory 로 바꿔 fromHira 에 넘긴다.
import { normalizeHiraCode } from '../../hira-disclosure/kcd.js';
import type { BasicVisit, DetailItem, HiraHistory } from '../../hira-disclosure/types.js';
import type { SilsonGrade } from '../../silson/index.js';
import type { MedicalProcedure, MedicalVisit } from '../domain/types.js';
import { amount, isoDate } from './codef-common.js';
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

/**
 * 기관 등급. CODEF 응답에 종별이 없어 이름으로 정한다(2026-12-08 사용자 결정).
 * 이름이 '의원'으로 끝나면 의원, 그 밖(병원·종합병원·보건소 등)은 공제가 가장 큰 상급종합 기준으로 둔다.
 * 실제 공제가 이보다 크지 않으므로 예상액이 부풀지 않는다(받을 수 없는 건을 받을 수 있다고 하지 않는다).
 */
export function gradeFromName(provider: string): SilsonGrade {
  return /의원$/.test(provider.replace(/s+/g, '')) ? 'clinic' : 'tertiary';
}

export function fromCodefHira(
  data: CodefHiraData | CodefHiraData[] | null | undefined,
  range: { from: string; to: string },
): { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } } {
  // data 가 비어 오면(null) 진료 없음으로 본다
  const list = (Array.isArray(data) ? data : [data]).filter((d): d is CodefHiraData => d != null);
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
