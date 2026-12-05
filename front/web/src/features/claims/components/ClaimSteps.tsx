import { CLAIM_STEPS, claimStepOf } from '../model/steps';
import type { ClaimSummary } from '../model/types';
import styles from './ClaimSteps.module.css';

/** 청구 진행 단계 막대(작성 → 서명 → 청구서 → 보내기 → 완료) */
export function ClaimSteps({ status }: { status: ClaimSummary['status'] }) {
  const current = claimStepOf(status);
  if (current === null) return null;
  const done = status === 'sent';
  return (
    <ol aria-label="청구 단계" className={styles.steps}>
      {CLAIM_STEPS.map((label, i) => {
        const state = done || i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={label} className={styles.step} data-state={state} aria-current={i === current ? 'step' : undefined}>
            <span aria-hidden="true" className={styles.bar} />
            <span className={styles.label}>
              <span className={styles.num}>{i + 1}</span>
              {label}
              {state === 'done' ? (
                <span aria-hidden="true" className={styles.check}>
                  ✓
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
