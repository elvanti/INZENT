import { formatFingerprint } from '../model/labels';
import styles from './devices.module.css';

/** 공개키 지문(64자 hex)을 4자씩 16묶음으로. 두 기기 화면에서 사람이 같은 모양으로 대조한다(R5: 사회공학 완화) */
export function Fingerprint({ value, label }: { value: string; label: string }) {
  return (
    <ol className={styles.fingerprint} aria-label={label} data-fingerprint={value.toLowerCase()}>
      {formatFingerprint(value).map((g, i) => (
        <li key={i}>{g}</li>
      ))}
    </ol>
  );
}
