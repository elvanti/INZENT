import type { CSSProperties } from 'react';
import type { ClaimStatus, ClaimTab } from '@yuzu/shared';
import { Panel } from '@yuzu/ui';
import styles from './claims.module.css';
import { LIST_TAB_LABELS } from '../model/progress';

const TILES = ['drafting', 'untact', 'failed', 'completed'] as const satisfies readonly Exclude<ClaimTab, 'all'>[];

/** 전체 청구(시안 08 청구 목록-01): 탭별 건수 칸 4개와 건수 막대, 탭에 없는 전송 중·취소는 머리 오른쪽에 */
export function ClaimSummaryCard({
  tabCounts,
  statusCounts,
}: {
  tabCounts: Record<ClaimTab, number>;
  statusCounts: Record<ClaimStatus, number>;
}) {
  const max = Math.max(...TILES.map((t) => tabCounts[t]));
  const others = [
    statusCounts.sending ? `전송 중 ${statusCounts.sending}` : null,
    statusCounts.canceled ? `취소 ${statusCounts.canceled}` : null,
  ].filter(Boolean);
  return (
    <Panel
      variant="dashboard"
      className={styles.summary}
      title="전체 청구"
      count={`${tabCounts.all}건`}
      actions={others.length ? <p className={styles.summaryHead}>{others.join(' · ')}</p> : null}
    >
      <ul className={styles.tiles}>
        {TILES.map((t) => (
          <li key={t} className={styles.tile} data-key={t} data-tone={t === 'failed' ? 'danger' : undefined}>
            <span className={styles.tileLabel}>{LIST_TAB_LABELS[t]}</span>
            <span className={styles.tileValue}>
              <strong>{tabCounts[t]}</strong>건
            </span>
            {tabCounts[t] > 0 ? (
              <span
                className={styles.bar}
                aria-hidden="true"
                style={{ '--fill': tabCounts[t] / max } as CSSProperties}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
