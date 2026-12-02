import { SecurityPanel } from './components/SecurityPanel';
import styles from './components/security.module.css';

export function SecurityPage() {
  return (
    <>
      <h1 className={styles.title}>보안 설정</h1>
      <SecurityPanel />
    </>
  );
}
