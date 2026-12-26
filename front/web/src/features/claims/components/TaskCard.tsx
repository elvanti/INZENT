import type { ReactNode } from 'react';
import styles from './ClaimDetail.module.css';

/**
 * 파란 '지금 할 일' 카드(시안 08 청구 상세-03): 왼쪽 제목(24)·한 줄 설명·단추, 오른쪽에 고르기 같은 내용이 있으면 나란히.
 * 단추는 흰 단추(taskMain)와 한 단계 밝은 파랑 단추(taskSub)를 쓴다.
 */
export function TaskCard({
  title,
  text,
  actions,
  side,
}: {
  title: string;
  text: ReactNode;
  actions?: ReactNode;
  side?: ReactNode;
}) {
  return (
    <section className={styles.task} aria-label="지금 할 일" data-side={side ? '' : undefined}>
      <div className={styles.taskMainCol}>
        <h2 className={styles.taskTitle}>{title}</h2>
        <p className={styles.taskText}>{text}</p>
        {actions ? <div className={styles.taskActions}>{actions}</div> : null}
      </div>
      {side ? <div className={styles.taskSide}>{side}</div> : null}
    </section>
  );
}
