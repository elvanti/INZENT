// 서버·검사가 돌려준 문제 목록
import styles from './edit.module.css';

export function IssueList({ issues, title }: { issues: readonly string[]; title?: string }) {
  if (!issues.length) return null;
  return (
    <div className={styles.issues} role="alert">
      {title ? <p className={styles.issuesTitle}>{title}</p> : null}
      <ul>
        {issues.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );
}
