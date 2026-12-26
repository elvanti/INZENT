import type { ReactNode } from 'react';
import { ChevronDownIcon } from '@yuzu/ui';
import styles from './ClaimDetail.module.css';

/**
 * 접었다 펴는 카드(시안 08 청구 상세-03 '메모 · 접힘'·'기록 · 접힘'): 접힌 줄에 제목과 한 줄 요약, 오른쪽 아래 화살표.
 * 브라우저의 details 를 써서 접어도 안의 입력은 그대로 남는다.
 */
export function FoldCard({ title, summary, children }: { title: string; summary: ReactNode; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary className={styles.foldHead}>
        <span className={styles.foldTitle}>{title}</span>
        <span className={styles.foldSummary}>{summary}</span>
        <ChevronDownIcon aria-hidden="true" className={styles.foldIcon} />
      </summary>
      <div className={styles.foldBody}>{children}</div>
    </details>
  );
}
