import { useMemo, useState } from 'react';
import {
  INTEREST_KINDS,
  INTEREST_KIND_LABELS,
  INTEREST_TAXES,
  INTEREST_TAX_LABELS,
  calculateSimpleInterest,
  type InterestKind,
  type InterestTax,
} from '@inzent/shared';
import { InlineNotice, PageHeader, Panel, TextField, ToggleBadgeGroup } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import styles from './components/simple-interest.module.css';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const digits = (s: string) => s.replace(/[^\d]/g, '');
/** 금액: 쉼표 등 구분자만 빼고 소수점 아래는 버린다(1,000,000.00 → 1000000. 숫자만 남기면 100배가 된다) */
const wonDigits = (s: string) => digits(s.split('.')[0] ?? '');
/** 이율은 숫자와 점 하나만, 소수 둘째 자리까지 */
const rateText = (s: string) => {
  const [int = '', ...rest] = s.replace(/[^\d.]/g, '').split('.');
  return rest.length ? `${int}.${rest.join('').slice(0, 2)}` : int;
};

/** 단리 계산기. 입력은 브라우저 안에서만 계산하고 저장·전송하지 않는다. */
export function SimpleInterestPage() {
  const [kind, setKind] = useState<InterestKind>('deposit');
  const [tax, setTax] = useState<InterestTax>('general');
  const [amount, setAmount] = useState('');
  const [rate, setRate] = useState('');
  const [months, setMonths] = useState('12');

  const result = useMemo(
    () =>
      amount && rate && months
        ? calculateSimpleInterest({
            kind,
            amount: Number(amount),
            annualRate: Number(rate),
            months: Number(months),
            tax,
          })
        : null,
    [kind, tax, amount, rate, months],
  );

  return (
    <div className={page.stack}>
      <PageHeader title="단리 계산기" description="예금·적금의 단리 이자와 세후 만기 금액을 계산합니다." />
      <Panel as="div" title="입력">
        <div className={page.stack}>
          <div className={page.group}>
            <span className={page.label}>상품</span>
            <ToggleBadgeGroup
              aria-label="상품 종류"
              value={kind}
              onChange={setKind}
              options={INTEREST_KINDS.map((k) => ({ value: k, label: INTEREST_KIND_LABELS[k] }))}
            />
          </div>
          <div className={page.group}>
            <span className={page.label}>세금</span>
            <ToggleBadgeGroup
              aria-label="과세 구분"
              value={tax}
              onChange={setTax}
              options={INTEREST_TAXES.map((t) => ({ value: t, label: INTEREST_TAX_LABELS[t] }))}
            />
          </div>
          <div className={styles.inputs}>
            <TextField
              id="interest-amount"
              label={kind === 'deposit' ? '맡기는 금액(원)' : '매달 넣는 금액(원)'}
              inputMode="numeric"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(wonDigits(e.target.value))}
            />
            <TextField
              id="interest-rate"
              label="연 이율(%)"
              inputMode="decimal"
              placeholder="3.5"
              value={rate}
              onChange={(e) => setRate(rateText(e.target.value))}
            />
            <TextField
              id="interest-months"
              label="기간(개월)"
              inputMode="numeric"
              value={months}
              onChange={(e) => setMonths(digits(e.target.value).slice(0, 3))}
            />
          </div>
        </div>
      </Panel>

      <Panel title="결과" aria-label="계산 결과">
        {result ? (
          <dl className={styles.totals}>
            <div>
              <dt>원금 합계</dt>
              <dd>{won(result.principal)}</dd>
            </div>
            <div>
              <dt>세전 이자</dt>
              <dd data-testid="interest">{won(result.interest)}</dd>
            </div>
            <div>
              <dt>세금</dt>
              <dd data-testid="tax">{won(result.tax)}</dd>
            </div>
            <div>
              <dt>세후 이자</dt>
              <dd>{won(result.netInterest)}</dd>
            </div>
            <div className={styles.maturity}>
              <dt>만기 받는 돈</dt>
              <dd data-testid="maturity">{won(result.maturity)}</dd>
            </div>
          </dl>
        ) : amount && rate && months ? (
          <InlineNotice tone="warning">금액·이율(0~100%)·기간(1~600개월)을 확인해 주세요.</InlineNotice>
        ) : (
          <p className={page.note}>금액·이율·기간을 넣으면 결과가 보입니다.</p>
        )}
        <p className={page.note}>
          {kind === 'deposit'
            ? '예금 이자 = 원금 × 연 이율 × 개월 ÷ 12'
            : '적금 이자 = 월 납입액 × 연 이율 ÷ 12 × n(n+1)/2 (n = 개월)'}
          . 이자는 원 미만, 세금은 10원 미만 버림. 실제 상품의 이자 계산 방식과 다를 수 있습니다.
        </p>
      </Panel>
    </div>
  );
}
