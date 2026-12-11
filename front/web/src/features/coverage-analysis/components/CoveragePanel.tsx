import { useId, useState } from 'react';
import { Button, Dialog, InlineNotice, MaskedText, Panel, Textarea } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { SAMPLE_POLICY_TEXT, maskRrnFull, runAnalysis, type CoverageResult } from '../model/analysis';
import styles from './coverage.module.css';
import { CoverageResultView } from './CoverageResultView';

/** initial: 고객 조회 결과로 미리 낸 분석(있으면 입력을 접고 결과부터 보인다) */
export function CoveragePanel({ initial = null }: { initial?: CoverageResult | null }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(!initial);
  const [editing, setEditing] = useState(true);
  const [result, setResult] = useState<CoverageResult | null>(initial);
  const [error, setError] = useState<string | null>(null);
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
          <CoverageResultView result={result} showPolicies />
        </>
      )}
    </div>
  );
}
