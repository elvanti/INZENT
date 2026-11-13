import { Link } from 'react-router';
import styles from './Page.module.css';

export function HomePage() {
  return (
    <>
      <h1 className={styles.title}>홈</h1>
      <div className={styles.cards}>
        <Link to="/claims/new" className={styles.card}>
          <strong>청구 작성</strong>
          <span className={styles.muted}>보험금 청구서를 작성합니다.</span>
        </Link>
        <Link to="/coverage" className={styles.card}>
          <strong>보장분석</strong>
          <span className={styles.muted}>증권 텍스트로 보장 현황을 분석합니다.</span>
        </Link>
      </div>
    </>
  );
}
