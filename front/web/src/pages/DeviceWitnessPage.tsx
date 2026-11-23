import { EnrollWitnessView } from '../features/devices';
import styles from './Page.module.css';

export function DeviceWitnessPage() {
  return (
    <>
      <h1 className={styles.title}>열 수 없는 키 확인</h1>
      <EnrollWitnessView />
    </>
  );
}
