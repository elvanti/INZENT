import { formatExactWon, type CarContract, type DamoaCar, type DamoaCoverage } from '@inzent/shared';
import { Badge, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { carsOf, damoaOf, type CustomerSubmission } from '../../unclaimed';
import styles from '@inzent/ui/styles/cards.module.css';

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

const COVERAGE_ROWS: [keyof DamoaCoverage, string][] = [
  ['bodily2', '대인배상Ⅱ'],
  ['property', '대물배상'],
  ['selfInjury', '자기신체'],
  ['uninsured', '무보험차상해'],
  ['ownCar', '자기차량손해'],
  ['roadside', '긴급출동'],
  ['surchargeBase', '물적사고 할증기준'],
  ['driverRange', '운전자 범위'],
  ['youngestBirth', '최연소 운전자'],
];

function DamoaCarCard({ c }: { c: DamoaCar }) {
  const car = [c.carName, c.carNo].filter(Boolean).join(' · ');
  const coverage = c.coverage
    ? COVERAGE_ROWS.map(([k, label]) => [label, c.coverage![k]] as const).filter(([, v]) => v)
    : [];
  const cheapest = c.quotes?.find((q) => q.premium !== null)?.premium ?? null;
  return (
    <li className={styles.card} aria-label={`보험다모아 ${car}`}>
      <div className={styles.head}>
        <span className={styles.insurer}>{c.insurerName || '보험사 모름'}</span>
        {c.calcAble ? <Badge tone="warning">갱신 대상</Badge> : null}
      </div>
      <p className={styles.name}>{car}</p>
      <p className={styles.meta}>{`만기 ${c.endDate ?? '모름'}`}</p>
      {coverage.length ? (
        <ul className={styles.riders} aria-label="기존 담보">
          {coverage.map(([label, v]) => (
            <li key={label}>{`${label} · ${v}`}</li>
          ))}
        </ul>
      ) : null}
      {c.quotes?.length ? (
        <div className={page.tableWrap}>
          <table className={page.table} aria-label="갱신 보험료 비교">
            <thead>
              <tr>
                <th scope="col">보험사</th>
                <th scope="col">예상 보험료</th>
                <th scope="col">차이</th>
              </tr>
            </thead>
            <tbody>
              {c.quotes.map((q, i) => (
                <tr key={i}>
                  <td>{q.insurerName}</td>
                  <td>{q.premium === null ? (q.note ?? '계산 안 됨') : formatExactWon(q.premium)}</td>
                  <td>
                    {q.premium === null || cheapest === null
                      ? ''
                      : q.premium === cheapest
                        ? '최저'
                        : `+${formatExactWon(q.premium - cheapest)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {c.note ? <p className={page.muted}>{c.note}</p> : null}
    </li>
  );
}

/** 보험다모아 갱신 보험료 비교(고객이 링크에서 자동차보험 비교까지 마친 제출본에만) */
function DamoaPanel({ cars, fetched }: { cars: DamoaCar[]; fetched: string }) {
  return (
    <Panel title="갱신 보험료 비교(보험다모아)">
      <div className={page.stack}>
        <p className={page.muted}>
          {`보험다모아 ${fetched} 조회 · 기존 담보와 같은 조건, 특별할인(마일리지·블랙박스 등) 없이 계산한 인터넷 가입 예상 보험료`}
        </p>
        {cars.length ? (
          <ul className={styles.list} aria-label="보험다모아 차량">
            {cars.map((c, i) => (
              <DamoaCarCard key={i} c={c} />
            ))}
          </ul>
        ) : (
          <p className={page.muted}>보험다모아에 본인 소유로 등록된 차량이 없습니다.</p>
        )}
      </div>
    </Panel>
  );
}

/** [자동차보험] 탭: 내보험다보여 로그인(가입내역과 같은 조회)으로 함께 받은 자동차보험 계약 + 보험다모아 갱신 보험료 비교 */
export function CarCards({ data, today = new Date() }: { data: CustomerSubmission; today?: Date }) {
  const damoa = data.kind === 'ok' ? damoaOf(data.submission) : null;
  const fetchedAt = data.kind === 'ok' ? data.submission.fetchedAt.slice(0, 10) : '';
  const contracts = <ContractPanel data={data} today={today} />;
  return damoa ? (
    <div className={page.stack}>
      {contracts}
      <DamoaPanel cars={damoa} fetched={fetchedAt} />
    </div>
  ) : (
    contracts
  );
}

function ContractPanel({ data, today }: { data: CustomerSubmission; today: Date }) {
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
