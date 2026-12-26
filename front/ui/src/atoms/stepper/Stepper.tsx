import { CheckIcon } from '../icons';
import styles from './Stepper.module.css';

export interface StepperProps {
  /** 단계 이름(순서대로) */
  steps: readonly string[];
  /** 지금 단계(0부터) */
  current: number;
  /** 화면 읽기 프로그램용 이름 */
  label?: string;
}

/**
 * 절차의 진행 표시(시안 A02 stepper). 동그라미 번호를 선으로 잇고 아래에 단계 이름을 둔다.
 * 지난 단계는 채운 동그라미에 체크, 지금 단계는 파란 테두리(마지막 단계면 채움), 남은 단계는 회색. aria-current="step".
 * 단계 이동은 호출자가 한다(표시만, 누를 수 없음 — 앞 단계 수정은 확인 화면의 "수정하기"로).
 */
export function Stepper({ steps, current, label = '진행 단계' }: StepperProps) {
  return (
    <nav aria-label={label} className={styles.root}>
      <p className={styles.sr}>
        {current + 1}/{steps.length} 단계
      </p>
      <ol className={styles.list}>
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'todo';
          return (
            <li
              key={s}
              className={styles.item}
              data-state={state}
              data-last={i === steps.length - 1 ? '' : undefined}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className={styles.dot} aria-hidden="true">
                {state === 'done' ? <CheckIcon /> : i + 1}
              </span>
              <span className={styles.name}>
                {s}
                {state === 'done' ? <span className={styles.sr}> (완료)</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
