import { EnrollRequestView } from './components/EnrollRequestView';
import styles from './components/devices.module.css';

export function DeviceAddPage() {
  return (
    <>
      <h1 className={styles.title}>기기 추가 요청</h1>
      <EnrollRequestView />
    </>
  );
}
