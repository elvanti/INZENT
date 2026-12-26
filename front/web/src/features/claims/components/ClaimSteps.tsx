import { CheckIcon } from '@yuzu/ui';
import { CLAIM_STEPS, claimStepOf } from '../model/steps';
import type { ClaimSummary } from '../model/types';
import styles from './ClaimSteps.module.css';

/** 청구 진행 단계(시안 08 청구 상세-03 '다섯 단계'): 번호 동그라미 40을 선으로 잇고 아래에 단계 이름 */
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
            <span aria-hidden="true" className={styles.num}>
              {state === 'done' ? <CheckIcon /> : i + 1}
            </span>
            <span className={styles.label}>
              {label}
              {state === 'done' ? <span className={styles.srOnly}> (끝남)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
