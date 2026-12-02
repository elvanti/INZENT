import { useMemo, useState } from 'react';
import {
  SILSON_GENERATIONS,
  SILSON_GENERATION_LABELS,
  SILSON_GRADES,
  SILSON_GRADE_LABELS,
  SILSON_NONCOVERED_KINDS,
  SILSON_NONCOVERED_LABELS,
  SILSON_WARNING_LABELS,
  calculateSilson,
  type SilsonCareType,
  type SilsonGeneration,
  type SilsonGrade,
  type SilsonNonCoveredKind,
} from '@bozone/shared';
import { InlineNotice, PageHeader, Panel, TextField, ToggleBadgeGroup } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import styles from './components/indemnity-calc.module.css';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const CARE: { value: SilsonCareType; label: string }[] = [
  { value: 'outpatient', label: '통원' },
  { value: 'inpatient', label: '입원' },
];
type Amounts = Record<'covered' | SilsonNonCoveredKind, string>;
const toWon = (s: string) => (s.trim() === '' ? 0 : Number(s));

/** 실손 예상 보험금 계산기(UX-31). 입력은 브라우저 안에서만 계산하고 저장·전송하지 않는다. */
export function IndemnityCalcPage() {
  const [generation, setGeneration] = useState<SilsonGeneration>('gen4');
  const [careType, setCareType] = useState<SilsonCareType>('outpatient');
  const [grade, setGrade] = useState<SilsonGrade>('clinic');
  const [amounts, setAmounts] = useState<Amounts>({ covered: '', general: '', manual: '', injection: '', mri: '' });

  const result = useMemo(
    () =>
      calculateSilson({
        generation,
        careType,
        grade,
        coveredSelfPay: toWon(amounts.covered),
        nonCovered: SILSON_NONCOVERED_KINDS.map((kind) => ({ kind, amount: toWon(amounts[kind]) })).filter(
          (n) => n.amount !== 0,
        ),
      }),
    [generation, careType, grade, amounts],
  );
  const field = (key: keyof Amounts, label: string) => (
    <TextField
      key={key}
      id={`calc-${key}`}
      label={label}
      inputMode="numeric"
      placeholder="0"
      value={amounts[key]}
      onChange={(e) => setAmounts((a) => ({ ...a, [key]: e.target.value.replace(/[^\d]/g, '') }))}
    />
  );

  return (
    <div className={page.stack}>
      <PageHeader title="실손 계산기" description="영수증 금액으로 실손의료보험 예상 지급액을 계산합니다." />
      <InlineNotice tone="warning">예상치이며 실제 지급액은 약관과 보험사 심사로 정해집니다.</InlineNotice>
      <Panel as="div" title="입력">
        <div className={page.stack}>
          <div className={styles.group}>
            <span className={page.label}>세대</span>
            <ToggleBadgeGroup
              aria-label="실손 세대"
              value={generation}
              onChange={setGeneration}
              options={SILSON_GENERATIONS.map((g) => ({ value: g, label: SILSON_GENERATION_LABELS[g] }))}
            />
          </div>
          <div className={styles.group}>
            <span className={page.label}>진료 구분</span>
            <ToggleBadgeGroup aria-label="입원·통원" value={careType} onChange={setCareType} options={CARE} />
          </div>
          <div className={styles.group}>
            <span className={page.label}>의료기관 종별</span>
            <ToggleBadgeGroup
              aria-label="의료기관 종별"
              value={grade}
              onChange={setGrade}
              options={SILSON_GRADES.map((g) => ({ value: g, label: SILSON_GRADE_LABELS[g] }))}
            />
          </div>
          <div className={styles.amounts}>
            {field('covered', '급여 본인부담금(원)')}
            {SILSON_NONCOVERED_KINDS.map((k) => field(k, `${SILSON_NONCOVERED_LABELS[k]}(원)`))}
          </div>
        </div>
      </Panel>

      <Panel as="div" title="결과" aria-label="계산 결과">
        <dl className={styles.totals}>
          <div>
            <dt>예상 지급액</dt>
            <dd data-testid="total-payout">{won(result.totalPayout)}</dd>
          </div>
          <div>
            <dt>공제(본인 부담)</dt>
            <dd data-testid="total-deductible">{won(result.totalDeductible)}</dd>
          </div>
          <div>
            <dt>대상 금액</dt>
            <dd>{won(result.totalAmount)}</dd>
          </div>
        </dl>
        {result.lines.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>항목</th>
                  <th>대상</th>
                  <th>공제</th>
                  <th>지급</th>
                  <th>계산식</th>
                </tr>
              </thead>
              <tbody>
                {result.lines.map((l) => (
                  <tr key={l.key}>
                    <td>{l.label}</td>
                    <td>{won(l.amount)}</td>
                    <td>{won(l.deductible)}</td>
                    <td>{won(l.payout)}</td>
                    <td className={styles.wrap}>{l.formula}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.note}>금액을 입력하면 줄별 내역이 보입니다.</p>
        )}
        {result.warnings.map((w) => (
          <InlineNotice key={w} tone="warning">
            {SILSON_WARNING_LABELS[w]}
          </InlineNotice>
        ))}
        {result.unverified.length > 0 ? (
          <InlineNotice tone="info" title="확인 필요 기준">
            <ul className={styles.bullets}>
              {result.unverified.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          </InlineNotice>
        ) : null}
      </Panel>
    </div>
  );
}
