import { useState } from 'react';
import { formatKoreanWon } from '@bozone/shared';
import { Button, Checkbox, MaskedText, Notice, Textarea } from '@bozone/ui';
import { SAMPLE_POLICY_TEXT, maskRrn, maskRrnFull, runAnalysis, type CoverageResult } from './analysis';
import styles from './CoveragePanel.module.css';

export function CoveragePanel() {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(true);
  const [result, setResult] = useState<CoverageResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyMatched, setOnlyMatched] = useState(true);

  const analyze = () => {
    setEditing(false);
    try {
      setResult(runAnalysis(text));
      setError(null);
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : '분석하지 못했습니다.');
    }
  };

  const rows = result ? result.rows.filter((r) => !onlyMatched || r.matchedRiderCount > 0) : [];

  return (
    <div className={styles.wrap}>
      <Notice>입력 내용은 저장되지 않습니다. 화면을 닫으면 사라집니다.</Notice>
      {editing ? (
        <Textarea
          label="증권 텍스트"
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text.trim() && setEditing(false)}
          placeholder="보험 증권 복사 텍스트를 붙여 넣으세요."
        />
      ) : (
        <div className={styles.preview}>
          <span className={styles.label} aria-hidden>
            증권 텍스트
          </span>
          {/* 주민번호 뒷자리 7자리 전부 가림(입력 미리보기 규칙). 마스킹은 analysis 유틸, MaskedText는 표시만 */}
          <MaskedText multiline aria-label="입력 원문(주민번호 가림)">
            {maskRrnFull(text)}
          </MaskedText>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            수정
          </Button>
        </div>
      )}
      <div className={styles.actions}>
        <Button onClick={analyze}>분석</Button>
        <Button
          variant="secondary"
          onClick={() => {
            setText(SAMPLE_POLICY_TEXT);
            setEditing(false);
          }}
        >
          샘플 넣기
        </Button>
      </div>
      {error && (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      )}
      {result && (
        <>
          <section className={styles.section} aria-label="파싱 결과">
            <h2 className={styles.sectionTitle}>파싱 결과</h2>
            <p className={styles.meta}>
              {maskRrn(result.policy.productName)} · 월 {result.policy.monthlyPremium.toLocaleString('ko-KR')}원 ·{' '}
              {result.policy.status}
            </p>
            {result.warnings.length > 0 && (
              <ul className={styles.warnings}>
                {result.warnings.map((w) => (
                  <li key={w}>{maskRrn(w)}</li>
                ))}
              </ul>
            )}
            <ul className={styles.riders}>
              {result.policy.riders.map((r) => (
                <li key={r.riderId}>
                  <span>{maskRrn(r.originalRawName)}</span>
                  <span className={styles.muted}>
                    {r.isMatched ? r.riderName : '미분류'} · {formatKoreanWon(r.coverageAmount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className={styles.section} aria-label="보장분석 결과">
            <h2 className={styles.sectionTitle}>보장분석 결과</h2>
            <Checkbox checked={onlyMatched} onCheckedChange={setOnlyMatched} label="가입된 항목만 보기" />
            <div className={styles.scroll}>
              <table className={styles.table}>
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
                      <td>{r.diagnosis}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
