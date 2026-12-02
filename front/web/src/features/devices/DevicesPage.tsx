import { DevicesPanel } from './components/DevicesPanel';
import styles from './components/devices.module.css';

export function DevicesPage() {
  return (
    <>
      <h1 className={styles.title}>내 기기</h1>
      <DevicesPanel />
    </>
  );
}
