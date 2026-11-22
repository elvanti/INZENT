import { SecurityPanel } from '../features/security';
import styles from './Page.module.css';

export function SecurityPage() {
  return (
    <>
      <h1 className={styles.title}>보안 설정</h1>
      <SecurityPanel />
    </>
  );
}
