import { useMemo, useState } from 'react';
import type { DisclosureReport } from '@inzent/shared';
import { Button, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { disclosureSummaryText } from '../model/summary';
import styles from './disclosure.module.css';

/** 판정 결과를 한 번에 복사하는 칸. 복사가 막히면(권한·비보안 주소) 글을 선택해 복사하게 안내한다 */
export function DisclosureSummary({ report }: { report: DisclosureReport }) {
  const text = useMemo(() => disclosureSummaryText(report), [report]);
  const [said, setSaid] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid('복사했습니다.');
    } catch {
      setSaid('복사하지 못했습니다. 아래 글을 선택해 복사해 주세요.');
    }
  };
  return (
    <Panel
      title="고지의무 요약"
      aria-label="고지의무 요약"
      actions={
        <Button variant="secondary" onClick={() => void copy()}>
          전체 복사
        </Button>
      }
    >
      {said ? (
        <p className={page.note} role="status">
          {said}
        </p>
      ) : null}
      <pre className={styles.summary}>{text}</pre>
    </Panel>
  );
}
