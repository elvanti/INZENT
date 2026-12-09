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
 * 절차의 진행 표시. 지난 단계·지금 단계·남은 단계를 번호와 이름으로 보여 준다(aria-current="step").
 * 단계 이동은 호출자가 한다(표시만, 누를 수 없음 — 앞 단계 수정은 확인 화면의 "고치기"로).
 */
export function Stepper({ steps, current, label = '진행 단계' }: StepperProps) {
  return (
    <nav aria-label={label}>
      <p className={styles.count}>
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
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className={styles.dot} aria-hidden="true">
                {state === 'done' ? '✓' : i + 1}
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
