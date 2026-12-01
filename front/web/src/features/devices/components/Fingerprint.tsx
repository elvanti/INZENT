import { formatFingerprint, PLATFORM_LABEL } from '../model/labels';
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

/**
 * 새 기기가 스스로 보고한 이름(label)·플랫폼. 공격자가 정할 수 있는 문자열이라 지문보다 덜 눈에 띄는 보조 텍스트로, 판단 기준이 아님을 밝힌다
 * (D053-M3a 검토 L1). 지문 아래에 둔다
 */
export function ReportedDeviceName({ label, platform }: { label: string | null; platform: string | null }) {
  const name = label ?? (platform ? PLATFORM_LABEL[platform] : undefined);
  if (!name) return null;
  return (
    <p className={styles.muted}>
      <small>기기가 보고한 이름: {name} — 새 기기가 정한 값이라 확인 기준이 아닙니다. 지문으로만 판단하세요.</small>
    </p>
  );
}
