// 심평원 "내 진료정보 열람" PDF 이력 → 미청구 판정 입력. 설계 §5.7
import { classifySurgery } from '../../hira-disclosure/disclosure.js';
import { isPharmacy } from '../../hira-disclosure/kcd.js';
import type { BasicVisit, HiraHistory } from '../../hira-disclosure/types.js';
import type { MedicalRecordSource } from '../application/ports.js';
import type { MedicalProcedure, MedicalVisit } from '../domain/types.js';

function careTypeOf(v: BasicVisit): MedicalVisit['careType'] {
  if (isPharmacy(v.provider)) return 'pharmacy';
  return v.visitType === '입원' ? 'inpatient' : 'outpatient';
}

export function fromHira(history: HiraHistory): {
  visits: MedicalVisit[];
  procedures: MedicalProcedure[];
  dataRange: { from: string | null; to: string | null };
} {
  const visits: MedicalVisit[] = history.basic.map((v) => ({
    id: `hira:${v.seq}:${v.date}:${v.provider}`,
    date: v.date,
    provider: v.provider,
    providerGrade: null, // PDF 에 기관 종별이 없다
    careType: careTypeOf(v),
    days: v.days,
    kcd: v.kcd,
    diseaseName: v.diseaseName,
    medicine: v.medicine,
    totalCost: v.totalCost,
    coveredSelfPay: null, // PDF 에 본인부담 금액이 없다
    nonCoveredSelfPay: null,
    source: 'hira_pdf',
  }));

  // 같은 날·기관·이름이 여러 줄(수량·약제 분할)로 나오므로 한 건으로 합친다.
  const seen = new Set<string>();
  const procedures: MedicalProcedure[] = [];
  for (const d of history.detail) {
    const level = classifySurgery(d);
    if (!level) continue;
    const key = `${d.date}|${d.provider}|${d.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    procedures.push({ date: d.date, provider: d.provider, name: d.name, level });
  }

  const dates = visits.map((v) => v.date).sort();
  return { visits, procedures, dataRange: { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null } };
}

/** 심평원 PDF 이력을 진료 자료 포트로 감싼다. */
export function hiraPdfSource(history: HiraHistory): MedicalRecordSource {
  return {
    load: async () => {
      const { visits, procedures } = fromHira(history);
      return { visits, procedures };
    },
  };
}
