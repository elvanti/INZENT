import { formatExactWon, type CarContract } from '@inzent/shared';
import { Badge, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { carsOf } from '../model/customerFlow';
import type { CustomerSubmission } from '../useCustomerSubmission';
import styles from './ContractCards.module.css';

/** 만기가 이 날수 안이면 갱신 안내로 남은 날을 보인다 */
const RENEWAL_DAYS = 60;
const DAY = 86_400_000;

/** 오늘(기기 날짜)부터 만기일까지 남은 날. 날짜를 모르면 null */
function daysLeft(endDate: string | null, today: Date): number | null {
  if (!endDate) return null;
  const [y, m, d] = endDate.split('-').map(Number);
  const end = Date.UTC(y!, m! - 1, d!);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((end - now) / DAY);
}

function CarCard({ c, today }: { c: CarContract; today: Date }) {
  const left = c.active ? daysLeft(c.endDate, today) : null;
  const car = [c.carName, c.carNo].filter(Boolean).join(' · ');
  const premium =
    c.premium === null ? '보험료 정보 없음' : [formatExactWon(c.premium), c.paymentCycle].filter(Boolean).join(' · ');
  return (
    <li className={styles.card} aria-label={`${c.insurerName} ${c.carName ?? c.productName}`}>
      <div className={styles.head}>
        <span className={styles.insurer}>{c.insurerName}</span>
        <Badge tone={c.active ? 'success' : 'neutral'}>{c.status || '정상'}</Badge>
        {left !== null && left >= 0 && left <= RENEWAL_DAYS ? (
          <Badge tone="warning">{`만기 ${left}일 전`}</Badge>
        ) : null}
      </div>
      <p className={styles.name}>{car || c.productName}</p>
      {car ? <p className={styles.meta}>{c.productName}</p> : null}
      <p className={styles.meta}>
        {c.startDate ?? '시작일 모름'} ~ {c.endDate ?? '만기일 모름'}
      </p>
      <p className={styles.meta}>{premium}</p>
      {c.coverages.length ? (
        <ul className={styles.riders} aria-label="담보">
          {c.coverages.map((v, i) => (
            <li key={i}>{[v.name, v.amount].filter(Boolean).join(' · ')}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** [자동차보험] 탭: 내보험다보여 로그인(가입내역과 같은 조회)으로 함께 받은 자동차보험 계약 */
export function CarCards({ data, today = new Date() }: { data: CustomerSubmission; today?: Date }) {
  const title = '자동차보험';
  if (data.kind === 'loading') return <p role="status">자동차보험을 여는 중…</p>;
  if (data.kind === 'error') return null; // 오류는 탭 묶음이 한 번만 알린다
  const cars = data.kind === 'ok' ? carsOf(data.submission) : null;
  const note = (text: string) => (
    <Panel title={title}>
      <p className={page.muted}>{text}</p>
    </Panel>
  );
  if (!cars)
    return note(
      data.kind === 'none'
        ? '고객 링크로 조회하면 자동차보험이 여기에 나옵니다.'
        : '다시 조회하면 자동차보험이 보입니다.',
    );
  if (!cars.length) return note('내보험다보여에 자동차보험 계약이 없습니다.');
  const live = cars.filter((c) => c.active);
  const ended = cars.filter((c) => !c.active);
  const fetched = data.kind === 'ok' ? data.submission.fetchedAt.slice(0, 10) : '';
  return (
    <Panel title={title}>
      <div className={page.stack}>
        <p className={page.muted}>{`자동차보험 · 내보험다보여 ${fetched} 조회 · 정상 ${live.length}건`}</p>
        {live.length ? (
          <ul className={styles.list} aria-label="정상 계약">
            {live.map((c, i) => (
              <CarCard key={i} c={c} today={today} />
            ))}
          </ul>
        ) : null}
        {ended.length ? (
          <details>
            <summary>해지·만기 계약 {ended.length}건</summary>
            <ul className={styles.list} aria-label="해지·만기 계약">
              {ended.map((c, i) => (
                <CarCard key={i} c={c} today={today} />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </Panel>
  );
}
