import { Button, InlineNotice } from '@bozone/ui';
import styles from './PwaUpdateNotice.module.css';

/** 표시 전용. 대기 중인 새 서비스 워커가 있으면 하단에 안내하고, 누르면 onUpdate(skipWaiting + reload). */
export function PwaUpdateNotice({ needRefresh, onUpdate }: { needRefresh: boolean; onUpdate: () => void }) {
  if (!needRefresh) return null;
  return (
    <div className={styles.root}>
      <InlineNotice tone="info" role="status">
        <span className={styles.row}>
          <span>새 버전이 있습니다</span>
          <Button size="md" onClick={onUpdate}>
            새로고침
          </Button>
        </span>
      </InlineNotice>
    </div>
  );
}
