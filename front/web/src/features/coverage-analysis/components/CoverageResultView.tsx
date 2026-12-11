import { useState } from 'react';
import { formatKoreanWon } from '@inzent/shared';
import { Checkbox, InlineNotice, Panel, StatusBadge, type StatusTone } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { maskRrn, type CoverageResult } from '../model/analysis';
import styles from './coverage.module.css';
import { PolicyCards } from './PolicyCards';

const DIAGNOSIS_TONE: Record<string, StatusTone> = { 충분: 'success', 부족: 'warning', 미가입: 'neutral' };

/**
 * 분석 결과(요약·경고·보장별 분석). showPolicies: 분석에 쓴 증권 카드도 보인다(/coverage 붙여 넣기 화면).
 * 고객 상세 [가입내역]은 위에 이미 카드가 있어 빼고 쓴다.
 */
export function CoverageResultView({
  result,
  showPolicies = false,
}: {
  result: CoverageResult;
  showPolicies?: boolean;
}) {
  const [onlyMatched, setOnlyMatched] = useState(true);
  const rows = result.rows.filter((r) => !onlyMatched || r.matchedRiderCount > 0);
  const subscribed = result.rows.filter((r) => r.matchedRiderCount > 0).length;
  return (
    <>
      <section aria-label="분석 결과 요약" className={styles.summary}>
        <Panel as="div">
          <p className={page.note}>증권</p>
          <p className={styles.statValue}>
            {result.policies.length === 1 ? maskRrn(result.policies[0]!.productName) : `${result.policies.length}건`}
          </p>
          <p className={page.note}>
            월 {result.policies.reduce((a, p) => a + p.monthlyPremium, 0).toLocaleString('ko-KR')}원 ·{' '}
            {result.policies[0]?.status ?? '유지'}
          </p>
        </Panel>
        <Panel as="div">
          <p className={page.note}>가입 특약</p>
          <p className={styles.statValue}>{result.policies.reduce((a, p) => a + p.riders.length, 0)}건</p>
        </Panel>
        <Panel as="div">
          <p className={page.note}>미가입 항목</p>
          <p className={styles.statValue}>{result.rows.length - subscribed}건</p>
        </Panel>
      </section>
      {result.warnings.length > 0 && (
        <InlineNotice tone="warning">
          <ul className={page.bullets}>
            {result.warnings.map((w) => (
              <li key={w}>{maskRrn(w)}</li>
            ))}
          </ul>
        </InlineNotice>
      )}
      {showPolicies ? (
        <Panel title="가입내역" headingLevel={3}>
          <PolicyCards policies={result.policies} />
        </Panel>
      ) : null}
      <Panel
        title="보장별 분석"
        headingLevel={3}
        actions={<Checkbox checked={onlyMatched} onCheckedChange={setOnlyMatched} label="가입된 항목만 보기" />}
      >
        <div className={page.tableWrap}>
          <table className={page.table}>
            <thead>
              <tr>
                <th>보장</th>
                <th>현재</th>
                <th>권장</th>
                <th>부족</th>
                <th>진단</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.standardCode}>
                  <td>{r.standardName}</td>
                  <td>{formatKoreanWon(r.currentAmount)}</td>
                  <td>{formatKoreanWon(r.recommendedAmount)}</td>
                  <td>{formatKoreanWon(r.shortageAmount)}</td>
                  <td>
                    <StatusBadge tone={DIAGNOSIS_TONE[r.diagnosis] ?? 'neutral'}>{r.diagnosis}</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
