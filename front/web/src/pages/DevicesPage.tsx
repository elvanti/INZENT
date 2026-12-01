import { DevicesPanel } from '../features/devices';
import styles from './Page.module.css';

export function DevicesPage() {
  return (
    <>
      <h1 className={styles.title}>내 기기</h1>
      <DevicesPanel />
    </>
  );
}
