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

const compact = (s: string): string => s.replace(/\s+/g, '');

/**
 * 진료 줄 id 를 내용으로 만든다. seq 는 PDF 마다 다시 매겨져 기간이 겹치는 PDF 두 개를 넣으면 같은 진료가 두 번 셌다.
 * 한 PDF 안에 내용이 똑같은 줄이 여럿이면 순번(#n)으로 나눠, 다른 PDF 의 같은 줄과는 같은 id 가 되게 한다.
 */
function visitIds(basic: readonly BasicVisit[]): string[] {
  const seen = new Map<string, number>();
  return basic.map((v) => {
    const content = [v.date, compact(v.provider), v.visitType, v.kcd ?? '', v.days, v.totalCost ?? ''].join('|');
    const n = (seen.get(content) ?? 0) + 1;
    seen.set(content, n);
    return `hira:${content}#${n}`;
  });
}

export function fromHira(history: HiraHistory): {
  visits: MedicalVisit[];
  procedures: MedicalProcedure[];
  dataRange: { from: string | null; to: string | null };
} {
  const ids = visitIds(history.basic);
  const visits: MedicalVisit[] = history.basic.map((v, i) => ({
    id: ids[i]!,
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
    const key = `${d.date}|${compact(d.provider)}|${d.name}`;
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
