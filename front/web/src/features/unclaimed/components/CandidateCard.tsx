import type { UnclaimedCandidate } from '@inzent/shared';
import { Badge, Button } from '@inzent/ui';
import styles from './ResultLists.module.css';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const CARE: Record<string, string> = { inpatient: '입원', outpatient: '통원' };

/** 후보 한 건: 사건·예상 금액·기한·근거(실손) 또는 확인할 것(정액) + [청구]·[해당 없음] */
export function CandidateCard({
  c,
  claimed,
  busy,
  onClaim,
  onDismiss,
}: {
  c: UnclaimedCandidate;
  claimed: boolean;
  busy: boolean;
  onClaim: () => void;
  onDismiss: () => void;
}) {
  const e = c.event;
  const care = CARE[e.careType] ?? e.careType;
  return (
    <li className={styles.card} aria-label={`${e.date} ${e.provider} ${c.label}`}>
      <div className={styles.head}>
        <strong>
          {c.tier === 'needs_check' ? `${c.label} ` : null}
          {e.date} {e.provider} {care}
          {e.careType === 'inpatient' && e.days > 0 ? ` ${e.days}일` : null}
        </strong>
        {c.urgent ? <Badge tone="warning">기한 임박</Badge> : null}
        {claimed ? <Badge tone="success">청구 작성함</Badge> : null}
      </div>
      <p className={styles.meta}>
        {c.estimate.amount !== null ? `예상 ${won(c.estimate.amount)}` : '금액 확인 필요'} · 기한 {c.deadline}
        {e.diseaseName ? ` · ${e.diseaseName}` : null}
      </p>
      {c.reasons.length > 0 ? (
        <ul className={styles.notes} aria-label="근거">
          {c.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {c.checks.length > 0 ? (
        <ul className={styles.notes} aria-label="확인할 것">
          {c.checks.map((r) => (
            <li key={r}>확인할 것: {r}</li>
          ))}
        </ul>
      ) : null}
      <div className={styles.actions}>
        <Button disabled={busy} onClick={onClaim}>
          청구
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onDismiss}>
          해당 없음
        </Button>
      </div>
    </li>
  );
}
