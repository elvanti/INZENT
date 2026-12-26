import { Panel } from '@yuzu/ui';
import dash from '@yuzu/ui/styles/dashboard.module.css';
import { monthlyTotal, type PolicyRow } from '../model/policyRows';
import styles from './PoliciesCard.module.css';

/** 카드에 보이는 줄 수(나머지는 전체 가입내역) */
const SHOWN = 4;
const SIZE = 208;
const STROKE = 30;
const R = (SIZE - STROKE) / 2;
const ROUND = 2 * Math.PI * R;
/** 조각 사이 흰 틈(px) */
const GAP = 3;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 월 보험료 도넛(정상 계약만). 조각은 12시부터 시계 방향 */
function Donut({ rows }: { rows: readonly PolicyRow[] }) {
  const total = monthlyTotal(rows);
  const parts = rows.filter((r) => r.monthly && r.monthly > 0);
  let start = 0;
  return (
    <div className={styles.donut} role="img" aria-label={`월 보험료 ${won(total)}`}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <circle className={styles.ring} cx={SIZE / 2} cy={SIZE / 2} r={R} strokeWidth={STROKE} />
        {total > 0
          ? parts.map((r) => {
              const len = (r.monthly! / total) * ROUND;
              const seg = (
                <circle
                  key={r.key}
                  className={styles.seg}
                  data-color={r.color}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={R}
                  strokeWidth={STROKE}
                  strokeDasharray={`${Math.max(0, len - (parts.length > 1 ? GAP : 0))} ${ROUND}`}
                  strokeDashoffset={-start}
                  transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                />
              );
              start += len;
              return seg;
            })
          : null}
      </svg>
      <div className={styles.center}>
        <span className={styles.centerLabel}>월 보험료</span>
        <strong className={styles.centerValue}>{won(total)}</strong>
      </div>
    </div>
  );
}

/**
 * 고객 상세 [조회 결과]의 가입내역 카드(시안 08 고객 상세-01): 월 보험료 도넛 + 보험 줄(색 표시·상품·보험사·보험료·만기).
 * 줄을 누르면 전체 가입내역(자동차보험은 자동차보험 화면)을 연다. [증권 추가]는 전체 가입내역의 증권 등록.
 */
export function PoliciesCard({
  rows,
  loading,
  onAdd,
  onOpen,
}: {
  rows: readonly PolicyRow[];
  /** 고객 제출본을 여는 중(저장한 증권만 먼저 보인다) */
  loading: boolean;
  onAdd: () => void;
  onOpen: (target: 'policies' | 'car') => void;
}) {
  const shown = rows.slice(0, SHOWN);
  return (
    <Panel
      variant="dashboard"
      title="가입내역"
      count={`${rows.length}건`}
      actions={
        <button type="button" className={dash.headLink} onClick={onAdd}>
          증권 추가
        </button>
      }
    >
      {rows.length ? (
        <div className={styles.body}>
          <Donut rows={rows} />
          <ul className={styles.rows}>
            {shown.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  className={styles.row}
                  data-live={r.live ? '' : undefined}
                  onClick={() => onOpen(r.car ? 'car' : 'policies')}
                >
                  <span className={styles.swatch} data-color={r.color} aria-hidden="true" />
                  <span className={styles.main}>
                    <strong className={styles.name}>{r.name}</strong>
                    <span className={styles.meta}>{r.insurer}</span>
                  </span>
                  <span className={styles.side}>
                    {r.live ? (
                      <strong className={styles.premium}>{r.monthly === null ? '보험료 모름' : won(r.monthly)}</strong>
                    ) : (
                      <strong className={styles.status}>{r.status}</strong>
                    )}
                    {r.until ? <span className={styles.meta}>{r.until}</span> : null}
                  </span>
                </button>
              </li>
            ))}
            {rows.length > SHOWN ? (
              <li>
                <button type="button" className={dash.headLink} onClick={() => onOpen('policies')}>
                  {rows.length - SHOWN}건 더 보기
                </button>
              </li>
            ) : null}
          </ul>
        </div>
      ) : loading ? (
        <p role="status">가입내역을 여는 중…</p>
      ) : (
        <p className={dash.empty}>고객 링크로 조회하거나 [증권 추가]로 증권을 넣으면 여기에 보여요.</p>
      )}
    </Panel>
  );
}
