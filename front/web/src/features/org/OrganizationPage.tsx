import { OrganizationPanel } from './components/OrganizationPanel';
import styles from './components/org.module.css';

/** 조직 관리(소유자·관리자): 구성원 역할, 초대, 보조자 배정 */
export function OrganizationPage() {
  return (
    <>
      <h1 className={styles.title}>조직 관리</h1>
      <OrganizationPanel />
    </>
  );
}
