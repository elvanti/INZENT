import styles from './BrandMark.module.css';

export type BrandMarkProps = { size?: number };

/** INZENT 표지: 방패(Insurance) 안의 사람(Agent). 잉크 바탕이라 밝은·어두운 면 어디에나 놓인다. */
export function BrandMark({ size = 28 }: BrandMarkProps) {
  return (
    <svg className={styles.mark} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect className={styles.tile} width="24" height="24" rx="6" />
      <path className={styles.shield} d="M12 2.5l7.5 3.2v5.8c0 4.6-3.1 8.3-7.5 10-4.4-1.7-7.5-5.4-7.5-10V5.7z" />
      <circle className={styles.person} cx="12" cy="10.2" r="2.7" />
      <path className={styles.arc} d="M7.6 16.4c1-2 2.6-3.1 4.4-3.1s3.4 1.1 4.4 3.1" />
    </svg>
  );
}
