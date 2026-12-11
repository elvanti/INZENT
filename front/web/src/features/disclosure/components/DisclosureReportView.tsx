import type { DisclosureReport, Finding, QuestionResult, Verdict } from '@inzent/shared';
import { InlineNotice, Panel, StatusBadge, type StatusTone } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { DisclosureSummary } from './DisclosureSummary';
import styles from './disclosure.module.css';

const VERDICT: Record<Verdict, { label: string; tone: StatusTone }> = {
  disclose: { label: '고지', tone: 'danger' },
  check: { label: '확인', tone: 'warning' },
  skip: { label: '해당없음', tone: 'neutral' },
};
const ANSWER_TONE: Record<QuestionResult['answer'], StatusTone> = {
  예: 'danger',
  '확인 필요': 'warning',
  아니오: 'success',
};

function FindingItem({ f }: { f: Finding }) {
  const v = VERDICT[f.verdict];
  return (
    <li className={styles.finding}>
      <div className={styles.inline}>
        <StatusBadge tone={v.tone}>{v.label}</StatusBadge>
        <span className={styles.findingName}>
          {f.kcd} {f.diseaseName}
        </span>
      </div>
      <ul className={styles.reasons}>
        {f.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </li>
  );
}

function Question({ q }: { q: QuestionResult }) {
  return (
    <section className={styles.question} aria-label={`${q.id} ${q.label}`}>
      <div className={styles.inline}>
        <h4 className={styles.questionTitle}>
          {q.id}. {q.label}
        </h4>
        <StatusBadge tone={ANSWER_TONE[q.answer]}>{q.answer}</StatusBadge>
        <span className={styles.caption}>
          {q.from} ~ {q.to}
        </span>
      </div>
      {q.findings.length > 0 ? (
        <ul className={styles.findings}>
          {q.findings.map((f) => (
            <FindingItem key={`${f.groupKey}-${f.verdict}`} f={f} />
          ))}
        </ul>
      ) : null}
      {q.notes.map((n) => (
        <p key={n} className={styles.caption}>
          {n}
        </p>
      ))}
    </section>
  );
}

/** 고지의무 판정 결과(표준체·간편체). 도구 화면과 고객 상세 탭이 같이 쓴다 */
export function DisclosureReportView({ report }: { report: DisclosureReport }) {
  return (
    <>
      <DisclosureSummary report={report} />
      <Panel title={`결과(기준일 ${report.referenceDate})`} aria-label="판정 결과">
        {report.dataFrom ? (
          <p className={styles.caption}>
            자료 {report.dataFrom} ~ {report.dataTo}
          </p>
        ) : null}
        <div className={page.stack}>
          <div className={styles.actions}>
            {(['disclose', 'check', 'skip'] as const).map((v) => (
              <StatusBadge key={v} tone={VERDICT[v].tone}>
                {VERDICT[v].label}
              </StatusBadge>
            ))}
          </div>
          <h3 className={styles.sectionTitle}>표준체</h3>
          {report.standard.map((q) => (
            <Question key={q.id} q={q} />
          ))}
          <h3 className={styles.sectionTitle}>간편체</h3>
          {report.simplified.map((q) => (
            <Question key={q.id} q={q} />
          ))}
          {report.warnings.map((w) => (
            <InlineNotice key={w} tone="warning">
              {w}
            </InlineNotice>
          ))}
        </div>
      </Panel>
    </>
  );
}
