// 판정 결과 → 설계사가 읽고 옮겨 적을 수 있는 글.
import type { DisclosureReport, QuestionResult, Verdict } from './disclosure.js';

const MARK: Record<Verdict, string> = { disclose: '[고지]', check: '[확인]', skip: '[해당없음]' };

function questionText(q: QuestionResult, withSkipped: boolean): string[] {
  const out = [`■ ${q.id} ${q.label} (${q.from} ~ ${q.to}) → ${q.answer}`];
  for (const f of q.findings) {
    if (f.verdict === 'skip' && !withSkipped) continue;
    out.push(`  ${MARK[f.verdict]} ${f.kcd} ${f.diseaseName}`);
    for (const r of f.reasons) out.push(`      - ${r}`);
  }
  for (const n of q.notes) out.push(`  ※ ${n}`);
  return out;
}

export interface FormatOptions {
  /** 고지 대상이 아닌 항목(간편 '계속 치료' 등)도 보여 줄지. 기본 true */
  withSkipped?: boolean;
  /** 상병별 요약을 붙일지. 기본 true */
  withDiseases?: boolean;
}

export function formatDisclosureReport(r: DisclosureReport, o: FormatOptions = {}): string {
  const withSkipped = o.withSkipped ?? true;
  const lines: string[] = [];
  lines.push(`알릴의무 판정 — 기준일 ${r.referenceDate} (자료 ${r.dataFrom ?? '?'} ~ ${r.dataTo ?? '?'})`);
  lines.push('');
  lines.push('[표준체]');
  for (const q of r.standard) lines.push(...questionText(q, withSkipped));
  lines.push('');
  lines.push('[간편체]');
  for (const q of r.simplified) lines.push(...questionText(q, withSkipped));
  if (o.withDiseases ?? true) {
    lines.push('');
    lines.push('[상병별 요약]');
    for (const d of r.diseases) lines.push(`  ${d.line}`);
  }
  if (r.excluded.length) {
    lines.push('');
    lines.push(`[판정에서 뺀 기록 ${r.excluded.length}건]`);
    const byReason = new Map<string, number>();
    for (const e of r.excluded) byReason.set(e.reason, (byReason.get(e.reason) ?? 0) + 1);
    for (const [reason, n] of byReason) lines.push(`  ${reason} ${n}건`);
  }
  if (r.warnings.length) {
    lines.push('');
    lines.push('[주의]');
    for (const w of r.warnings) lines.push(`  ${w}`);
  }
  return lines.join('\n');
}
