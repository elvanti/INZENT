import { EnrollApproveView } from './components/EnrollApproveView';
import styles from './components/devices.module.css';

export function DeviceApprovePage() {
  return (
    <>
      <h1 className={styles.title}>새 기기 승인</h1>
      <EnrollApproveView />
    </>
  );
}
