import { Link } from 'react-router';
import { AlertIcon, CheckIcon, Panel } from '@yuzu/ui';
import styles from './ClaimDetail.module.css';

export interface ReadyItem {
  key: string;
  label: string;
  ok: boolean;
  /** 오른쪽 글자(예: '2장', 준비 안 됐으면 '저장 전') */
  value?: string;
  /** 누르면 그 일을 하는 곳으로: 화면 주소(to) 또는 이 화면 안 구역 열기(onOpen) */
  to?: string;
  onOpen?: () => void;
}

/** 준비 확인(시안 08 청구 상세-03): 몇 개 준비됐는지 · 칸 막대 · 항목마다 준비됨(파란 확인)·필요(주황 느낌표) */
export function ReadinessCard({ items }: { items: ReadyItem[] }) {
  const n = items.filter((i) => i.ok).length;
  return (
    <Panel
      variant="dashboard"
      className={styles.ready}
      title="준비 확인"
      actions={
        <p className={styles.readyCount}>
          <span aria-hidden="true">
            {n}/{items.length}
          </span>
          <span className={styles.srOnly}>
            {items.length}개 중 {n}개 준비
          </span>
        </p>
      }
    >
      <div className={styles.readyBars} aria-hidden="true">
        {items.map((i) => (
          <span key={i.key} data-ok={i.ok ? '' : undefined} />
        ))}
      </div>
      <ul className={styles.readyList}>
        {items.map((i) => {
          const body = (
            <>
              <span className={styles.readyIcon} aria-hidden="true">
                {i.ok ? <CheckIcon /> : <AlertIcon />}
              </span>
              <span className={styles.readyLabel}>{i.label}</span>
              {i.value ? <span className={styles.readyValue}>{i.value}</span> : null}
              {i.ok ? null : <span className={styles.srOnly}> (필요)</span>}
            </>
          );
          return (
            <li key={i.key} data-ok={i.ok ? '' : undefined}>
              {i.to ? (
                <Link to={i.to} className={styles.readyRow}>
                  {body}
                </Link>
              ) : i.onOpen ? (
                <button type="button" className={styles.readyRow} onClick={i.onOpen}>
                  {body}
                </button>
              ) : (
                <span className={styles.readyRow}>{body}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
