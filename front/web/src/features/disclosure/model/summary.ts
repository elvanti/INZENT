import type { DisclosureReport, QuestionResult } from '@inzent/shared';

const MARK = { disclose: '고지', check: '확인' } as const;

function questionLines(q: QuestionResult): string[] {
  const lines = [`${q.id}. ${q.label} (${q.from} ~ ${q.to}): ${q.answer}`];
  // 해당없음(skip)은 고지할 것이 아니라 붙여 넣을 글에서 뺀다
  for (const f of q.findings) {
    if (f.verdict === 'skip') continue;
    lines.push(`  - [${MARK[f.verdict]}] ${f.kcd} ${f.diseaseName}`.trimEnd());
    for (const r of f.reasons) lines.push(`      · ${r}`);
  }
  // 질문별 확인 안내(예: E2 '아니오'여도 그 전 5년 입원·수술은 고객에게 확인)도 화면처럼 붙인다
  for (const n of q.notes) lines.push(`  ※ ${n}`);
  return lines;
}

/** 고지의무 판정을 청약 메모·메신저에 그대로 붙여 넣을 글로 */
export function disclosureSummaryText(report: DisclosureReport): string {
  const head = [
    `[고지의무 요약] 기준일 ${report.referenceDate}`,
    ...(report.dataFrom ? [`자료 ${report.dataFrom} ~ ${report.dataTo}`] : []),
  ];
  const lines = [
    ...head,
    '',
    '■ 표준체',
    ...report.standard.flatMap(questionLines),
    '',
    '■ 간편체',
    ...report.simplified.flatMap(questionLines),
  ];
  if (report.warnings.length) lines.push('', '■ 주의', ...report.warnings.map((w) => `- ${w}`));
  lines.push('', '※ 참고용 판정이며 실제 고지 여부는 보험사 청약서 질문과 심사로 정해집니다.');
  return lines.join('\n');
}
