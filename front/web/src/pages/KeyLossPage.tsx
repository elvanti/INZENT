import { KeyLossPanel } from '../features/key-loss';
import styles from './Page.module.css';

export function KeyLossPage() {
  return (
    <>
      <h1 className={styles.title}>키 분실</h1>
      <KeyLossPanel />
    </>
  );
}
