import { decisionKeysOf, type UnclaimedCandidate } from '@inzent/shared';
import { Badge, Button } from '@inzent/ui';
import styles from './ResultLists.module.css';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const CARE: Record<string, string> = { inpatient: '입원', outpatient: '통원' };
/** 엔진이 표준 수술분류표로 정한 종(근거 문구 '… → N종 수술') */
const classOf = (c: UnclaimedCandidate): string | null =>
  c.reasons.map((r) => /→ ([1-5])종 수술$/.exec(r)?.[1]).find((x) => x !== undefined) ?? null;

/**
 * 진료 한 건과 그 진료로 청구할 수 있는 특약들. 가입 계약이 많으면 진료 하나에 특약이 수십 개라
 * 특약마다 카드를 만들면 같은 진료가 반복돼 읽을 수 없다. 진료는 한 번만, 특약은 줄로 보인다.
 */
export function EventGroup({
  items,
  insurerOf,
  statusOf,
  claimed,
  liveKeys,
  busy,
  onClaim,
  onDismiss,
}: {
  items: UnclaimedCandidate[];
  insurerOf: (policyId: string) => string;
  /** 해지·실효 등 정상이 아닌 계약·보장 상태 */
  statusOf: (c: UnclaimedCandidate) => string | undefined;
  claimed: ReadonlySet<string>;
  /** 지금 있는 실손 외래 후보 key(decisionKeysOf 참고) */
  liveKeys?: ReadonlySet<string>;
  busy: boolean;
  onClaim: (c: UnclaimedCandidate) => void;
  onDismiss: (c: UnclaimedCandidate) => void;
}) {
  const e = items[0]!.event;
  const care = CARE[e.careType] ?? e.careType;
  const known = items.map((c) => c.estimate.amount).filter((n): n is number => n !== null);
  const deadline = items.map((c) => c.deadline).reduce((a, b) => (b < a ? b : a));
  const reasons = [...new Set(items.flatMap((c) => c.reasons))];
  return (
    <li className={styles.card} role="group" aria-label={`${e.date} ${e.provider}`}>
      {/* 진료가 많으면 펼친 특약이 화면을 덮는다: 진료 한 줄만 보이고 눌러서 근거·특약을 연다 */}
      <details className={styles.eventFold}>
        <summary className={styles.eventSummary}>
          <div className={styles.head}>
            <strong>
              {e.date} {e.provider} {care}
              {e.careType === 'inpatient' && e.days > 0 ? ` ${e.days}일` : null}
            </strong>
            {items.some((c) => c.urgent) ? <Badge tone="warning">기한 임박</Badge> : null}
          </div>
          <p className={styles.meta}>
            특약 {items.length}개{known.length > 0 ? ` · 예상 합계 ${won(known.reduce((a, b) => a + b, 0))}` : null} ·
            기한 {deadline}
            {e.diseaseName ? ` · ${e.diseaseName}` : null}
          </p>
        </summary>
        {reasons.length > 0 ? (
          <ul className={styles.notes} aria-label="근거">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : null}
        <ul className={styles.riders}>
          {items.map((c) => (
            <li key={c.key} className={styles.rider} aria-label={`${insurerOf(c.policyId)} ${c.label}`}>
              <div className={styles.riderText}>
                <span>
                  <span className={styles.insurer}>{insurerOf(c.policyId)}</span> {c.label}
                </span>
                <span className={styles.meta}>
                  {classOf(c) ? `${classOf(c)}종 수술비 · ` : null}
                  {c.estimate.amount !== null ? `예상 ${won(c.estimate.amount)}` : '금액 확인 필요'}
                  {c.checks.length > 0 ? ` · 확인할 것: ${c.checks.join(', ')}` : null}
                </span>
              </div>
              {statusOf(c) ? <Badge tone="warning">{statusOf(c)}</Badge> : null}
              {decisionKeysOf(c, liveKeys).some((k) => claimed.has(k)) ? (
                <Badge tone="success">청구 작성함</Badge>
              ) : null}
              <div className={styles.actions}>
                <Button disabled={busy} onClick={() => onClaim(c)}>
                  청구
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => onDismiss(c)}>
                  해당 없음
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}
