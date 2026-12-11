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
} from '@inzent/shared';
import { InlineNotice, PageHeader, Panel, TextField, ToggleBadgeGroup } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import styles from './components/indemnity-calc.module.css';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const CARE: { value: SilsonCareType; label: string }[] = [
  { value: 'outpatient', label: '통원' },
  { value: 'inpatient', label: '입원' },
];
const SEVERITY: { value: 'nonsevere' | 'severe'; label: string }[] = [
  { value: 'nonsevere', label: '비중증' },
  { value: 'severe', label: '중증(암·뇌·심장·희귀난치 등)' },
];
const RIDER: { value: 'yes' | 'no'; label: string }[] = [
  { value: 'yes', label: '가입' },
  { value: 'no', label: '미가입' },
];
type Amounts = Record<'covered' | 'pharmacy' | 'coveredTotal' | SilsonNonCoveredKind, string>;
const toWon = (s: string) => (s.trim() === '' ? 0 : Number(s));

/** 실손 예상 보험금 계산기(UX-31). 입력은 브라우저 안에서만 계산하고 저장·전송하지 않는다. */
export function IndemnityCalcPage() {
  const [generation, setGeneration] = useState<SilsonGeneration>('gen4');
  const [careType, setCareType] = useState<SilsonCareType>('outpatient');
  const [grade, setGrade] = useState<SilsonGrade>('clinic');
  const [severity, setSeverity] = useState<'nonsevere' | 'severe'>('nonsevere');
  const [rider, setRider] = useState<'yes' | 'no'>('yes');
  const [amounts, setAmounts] = useState<Amounts>({
    covered: '',
    pharmacy: '',
    coveredTotal: '',
    general: '',
    manual: '',
    injection: '',
    mri: '',
  });

  const result = useMemo(
    () =>
      calculateSilson({
        generation,
        careType,
        grade,
        coveredSelfPay: toWon(amounts.covered),
        // 처방조제는 통원에만 넣는다(입원이면 계산에서 빼 경고가 뜨지 않게)
        pharmacySelfPay: careType === 'outpatient' ? toWon(amounts.pharmacy) : 0,
        hasNonCoveredRider: rider === 'yes',
        gen5Severe: generation === 'gen5' && severity === 'severe',
        // 5세대 통원: 급여 총액을 넣으면 실제 건강보험 부담률로, 비우면 종별 추정률로 계산
        coveredTotal: generation === 'gen5' && careType === 'outpatient' ? toWon(amounts.coveredTotal) : undefined,
        nonCovered: SILSON_NONCOVERED_KINDS.map((kind) => ({ kind, amount: toWon(amounts[kind]) })).filter(
          (n) => n.amount !== 0,
        ),
      }),
    [generation, careType, grade, amounts, severity, rider],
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
          <div className={page.group}>
            <span className={page.label}>세대</span>
            <ToggleBadgeGroup
              aria-label="실손 세대"
              value={generation}
              onChange={setGeneration}
              options={SILSON_GENERATIONS.map((g) => ({ value: g, label: SILSON_GENERATION_LABELS[g] }))}
            />
          </div>
          <div className={page.group}>
            <span className={page.label}>진료 구분</span>
            <ToggleBadgeGroup aria-label="입원·통원" value={careType} onChange={setCareType} options={CARE} />
          </div>
          <div className={page.group}>
            <span className={page.label}>의료기관 종별</span>
            <ToggleBadgeGroup
              aria-label="의료기관 종별"
              value={grade}
              onChange={setGrade}
              options={SILSON_GRADES.map((g) => ({ value: g, label: SILSON_GRADE_LABELS[g] }))}
            />
          </div>
          {generation === 'gen5' ? (
            <div className={page.group}>
              <span className={page.label}>질병 구분(5세대)</span>
              <ToggleBadgeGroup aria-label="중증 여부" value={severity} onChange={setSeverity} options={SEVERITY} />
              <p className={page.note}>
                5세대는 비급여를 중증 30%·비중증 50%로 나눕니다. 비중증의 도수·체외충격파·비급여 주사는 보장하지
                않습니다.
              </p>
            </div>
          ) : null}
          {generation !== 'gen2' ? (
            <div className={page.group}>
              <span className={page.label}>비급여 특약</span>
              <ToggleBadgeGroup aria-label="비급여 특약" value={rider} onChange={setRider} options={RIDER} />
            </div>
          ) : null}
          <div className={styles.amounts}>
            {field('covered', '급여 본인부담금(원)')}
            {careType === 'outpatient' ? field('pharmacy', '처방조제(약국) 본인부담금(원)') : null}
            {generation === 'gen5' && careType === 'outpatient'
              ? field('coveredTotal', '외래+처방 급여 총액(공단부담+본인부담, 원, 모르면 비움)')
              : null}
            {SILSON_NONCOVERED_KINDS.map((k) => field(k, `${SILSON_NONCOVERED_LABELS[k]}(원)`))}
          </div>
        </div>
      </Panel>

      <Panel title="결과" aria-label="계산 결과">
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
          <div className={page.tableWrap}>
            <table className={page.table}>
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
                    <td className={page.cellWrap}>{l.formula}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={page.note}>금액을 입력하면 줄별 내역이 보입니다.</p>
        )}
        {result.warnings.map((w) => (
          <InlineNotice key={w} tone="warning">
            {SILSON_WARNING_LABELS[w]}
          </InlineNotice>
        ))}
        {result.unverified.length > 0 ? (
          <InlineNotice tone="info" title="확인 필요 기준">
            <ul className={page.bullets}>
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
