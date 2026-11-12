import { ClaimForm } from '../features/claims/ClaimForm';
import styles from './Page.module.css';

export function ClaimsNewPage() {
  return (
    <>
      <h1 className={styles.title}>새 청구 작성</h1>
      <ClaimForm />
    </>
  );
}
