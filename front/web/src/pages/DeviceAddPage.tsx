import { EnrollRequestView } from '../features/devices';
import styles from './Page.module.css';

export function DeviceAddPage() {
  return (
    <>
      <h1 className={styles.title}>기기 추가 요청</h1>
      <EnrollRequestView />
    </>
  );
}
