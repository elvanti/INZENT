import { useId, useState } from 'react';
import { formatKoreanWon } from '@inzent/shared';
import {
  Button,
  Checkbox,
  Dialog,
  InlineNotice,
  MaskedText,
  Panel,
  StatusBadge,
  Textarea,
  type StatusTone,
} from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { SAMPLE_POLICY_TEXT, maskRrn, maskRrnFull, runAnalysis, type CoverageResult } from '../model/analysis';
import styles from './coverage.module.css';

const DIAGNOSIS_TONE: Record<string, StatusTone> = { 충분: 'success', 부족: 'warning', 미가입: 'neutral' };

/** initial: 고객 조회 결과로 미리 낸 분석(있으면 입력을 접고 결과부터 보인다) */
export function CoveragePanel({ initial = null }: { initial?: CoverageResult | null }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(!initial);
  const [editing, setEditing] = useState(true);
  const [result, setResult] = useState<CoverageResult | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [onlyMatched, setOnlyMatched] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const inputId = useId();
  const saveHintId = useId();

  const analyze = () => {
    try {
      setResult(runAnalysis(text));
      setError(null);
      setEditing(false);
      setOpen(false); // 성공하면 입력 영역을 자동으로 접는다
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : '분석하지 못했습니다.');
    }
  };

  const rows = result ? result.rows.filter((r) => !onlyMatched || r.matchedRiderCount > 0) : [];
  const subscribed = result ? result.rows.filter((r) => r.matchedRiderCount > 0).length : 0;

  return (
    <div className={page.stack}>
      <div className={styles.topRow}>
        <InlineNotice>입력 내용은 저장되지 않습니다. 화면을 닫으면 사라집니다.</InlineNotice>
        <Button variant="secondary" className={styles.noShrink} onClick={() => setHelpOpen(true)}>
          사용법 보기
        </Button>
        <Dialog
          open={helpOpen}
          onOpenChange={setHelpOpen}
          variant="center"
          title="보장분석 사용법"
          description="증권 텍스트를 붙여 넣고 [분석]을 누르면 가입 보장과 권장 금액을 비교한 분석 결과가 나옵니다."
        >
          <div className={styles.video}>영상 준비 중</div>
        </Dialog>
      </div>

      <Panel
        as="div"
        title="증권 텍스트"
        actions={
          <Button variant="ghost" aria-expanded={open} aria-controls={inputId} onClick={() => setOpen((o) => !o)}>
            {open ? '입력 접기' : '입력 다시 열기'}
          </Button>
        }
      >
        {open ? (
          <div id={inputId} className={styles.inputBody}>
            {editing ? (
              <Textarea
                id="coverage-policy-text"
                label="증권 텍스트"
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="보험 증권 복사 텍스트를 붙여 넣으세요."
              />
            ) : (
              <div className={styles.preview}>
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
          </div>
        ) : null}
      </Panel>

      {error && <InlineNotice tone="danger">{error}</InlineNotice>}

      {result && (
        <>
          <div className={page.spread}>
            <h2 className={page.subtitle}>분석 결과</h2>
            <span className={styles.save}>
              <Button variant="secondary" disabled aria-describedby={saveHintId}>
                저장
              </Button>
              <span id={saveHintId} className={page.hint}>
                곧 제공
              </span>
            </span>
          </div>
          <section aria-label="분석 결과 요약" className={styles.summary}>
            <Panel as="div">
              <p className={page.note}>증권</p>
              <p className={styles.statValue}>
                {result.policies.length === 1
                  ? maskRrn(result.policies[0]!.productName)
                  : `${result.policies.length}건`}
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
          <Panel title="가입 특약" headingLevel={3}>
            <div className={page.tableWrap}>
              <table className={page.table}>
                <thead>
                  <tr>
                    <th>원문</th>
                    <th>분류</th>
                    <th>보장금액</th>
                  </tr>
                </thead>
                <tbody>
                  {result.policies
                    .flatMap((p) => p.riders)
                    .map((r) => (
                      <tr key={r.riderId}>
                        <td className={page.cellWrap}>{maskRrn(r.originalRawName)}</td>
                        <td>{r.isMatched ? r.riderName : '미분류'}</td>
                        <td>{formatKoreanWon(r.coverageAmount)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Panel>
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
      )}
    </div>
  );
}
