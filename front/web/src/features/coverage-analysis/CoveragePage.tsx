import { CoveragePanel } from './components/CoveragePanel';
import styles from './components/coverage.module.css';

export function CoveragePage() {
  return (
    <>
      <h1 className={styles.title}>보장분석</h1>
      <CoveragePanel />
    </>
  );
}
