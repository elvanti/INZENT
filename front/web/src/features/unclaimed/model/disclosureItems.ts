// 고객 상세 알릴의무 카드·조회 결과 요약·고객 목록 할 일이 같이 쓰는 알릴의무 항목(표준체 질문 기준).
// 질병 묶음 하나가 한 항목이다. 여러 질문에 걸리면 가장 무거운 판정(알려야 해요 > 고객에게 확인)과 그 판정을 낸 첫 질문을 쓴다.
import { evaluateDisclosure, type DisclosureReport, type DiseaseSummary, type QuestionResult } from '@yuzu/shared';
import { hiraHistoryOf, type UnclaimedSubmission } from './customerFlow';

export interface DisclosureItem {
  groupKey: string;
  /** disclose = 알려야 해요, check = 고객에게 확인 */
  verdict: 'disclose' | 'check';
  /** '담석 입원 5일, 수술' */
  title: string;
  /** 가장 최근 진료일(YYYY-MM-DD) */
  date: string;
  /** '5년 이내 입원·수술 질문' 또는 '치료가 이어졌는지 물어보세요' */
  hint: string;
}

export type DisclosureJudgement =
  | { kind: 'ok'; report: DisclosureReport; items: DisclosureItem[] }
  /** 예전 형식(3년, 처방 없음) 제출본이라 판정에 쓰지 않는다 */
  | { kind: 'old' }
  | { kind: 'error'; message: string };

type StandardId = Extract<QuestionResult['id'], 'S1' | 'S2' | 'S3' | 'S4'>;
const QUESTION: Record<StandardId, string> = {
  S1: '3개월 이내 진료 질문',
  S2: '약물 상시 복용 질문',
  S3: '1년 이내 추가검사 질문',
  S4: '5년 이내 입원·수술 질문',
};
const ASK: Record<StandardId, string> = {
  S1: '최근 3개월 진료를 물어보세요',
  S2: '약을 계속 먹는지 물어보세요',
  S3: '추가검사를 받았는지 물어보세요',
  S4: '치료가 이어졌는지 물어보세요',
};

/** '담석 입원 5일, 수술': 입원 날수 합·수술, 둘 다 없으면 통원(또는 투약) */
function titleOf(d: DiseaseSummary): string {
  const parts: string[] = [];
  const days = d.inpatientStays.reduce((n, s) => n + s.days, 0);
  if (days) parts.push(`입원 ${days}일`);
  if (d.surgeries.some((s) => s.level === 'surgery')) parts.push('수술');
  if (!parts.length) parts.push(d.outpatientVisits ? '통원' : d.medications.length ? '투약' : '진료');
  return `${d.diseaseName} ${parts.join(', ')}`;
}

/** 표준체 판정을 항목으로. 알려야 해요가 먼저, 같은 판정은 최근 진료가 먼저 */
export function disclosureItemsOf(report: DisclosureReport): DisclosureItem[] {
  const found = new Map<string, { verdict: 'disclose' | 'check'; question: StandardId }>();
  for (const q of report.standard) {
    if (!(q.id in QUESTION)) continue;
    for (const f of q.findings) {
      if (f.verdict === 'skip') continue;
      const had = found.get(f.groupKey);
      if (!had || (had.verdict === 'check' && f.verdict === 'disclose'))
        found.set(f.groupKey, { verdict: f.verdict, question: q.id as StandardId });
    }
  }
  const items: DisclosureItem[] = [];
  for (const [groupKey, { verdict, question }] of found) {
    const d = report.diseases.find((x) => x.groupKey === groupKey);
    items.push({
      groupKey,
      verdict,
      title: d ? titleOf(d) : groupKey,
      date: d?.lastDate ?? report.referenceDate,
      hint: verdict === 'disclose' ? QUESTION[question] : ASK[question],
    });
  }
  return items.sort((a, b) =>
    a.verdict === b.verdict ? b.date.localeCompare(a.date) : a.verdict === 'disclose' ? -1 : 1,
  );
}

/** 고객 제출본(심평원 5년)으로 판정한다. 기준일은 조회한 날(고지의무 전체 화면의 기본값과 같다) */
export function judgeDisclosure(sub: UnclaimedSubmission): DisclosureJudgement {
  const history = sub.version === 1 ? null : hiraHistoryOf(sub);
  if (!history || sub.version === 1) return { kind: 'old' };
  try {
    const report = evaluateDisclosure(history, { referenceDate: sub.medical.range.to });
    return { kind: 'ok', report, items: disclosureItemsOf(report) };
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : '판정에 실패했습니다.' };
  }
}
