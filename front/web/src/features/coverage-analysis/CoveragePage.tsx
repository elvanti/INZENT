import { CoveragePanel } from './CoveragePanel';
import styles from './CoveragePage.module.css';

export function CoveragePage() {
  return (
    <>
      <h1 className={styles.title}>보장분석</h1>
      <CoveragePanel />
    </>
  );
}
