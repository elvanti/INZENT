import styles from './NotFoundPage.module.css';

export function NotFoundPage() {
  return (
    <>
      <h1 className={styles.title}>페이지를 찾을 수 없습니다</h1>
      <p className={styles.muted}>주소를 확인해 주세요.</p>
    </>
  );
}
