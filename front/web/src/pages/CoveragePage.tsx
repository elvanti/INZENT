import { CoveragePanel } from '../features/coverage-analysis/CoveragePanel';
import styles from './Page.module.css';

export function CoveragePage() {
  return (
    <>
      <h1 className={styles.title}>보장분석</h1>
      <CoveragePanel />
    </>
  );
}
