import type { RetentionResult } from '@inzent/shared';
import styles from './sales.module.css';

export const pct = (r: RetentionResult) => (r.rate === null ? '-' : `${r.rate}%`);

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
    </div>
  );
}
