import { useState, type ReactNode } from 'react';
import { CONSENT_TYPE_LABELS } from '@inzent/shared';
import { Button, Checkbox } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import type { ConsentDocumentsResult } from '../publicApi';
import styles from './ConsentStep.module.css';

type Doc = ConsentDocumentsResult['documents'][number];

/** 동의서 본문: "## " 줄은 소제목, 나머지는 문단 */
function Body({ text }: { text: string }) {
  return (
    <div className={styles.body}>
      {text
        .split('\n')
        .map((line, i) => (line.startsWith('## ') ? <h4 key={i}>{line.slice(3)}</h4> : <p key={i}>{line}</p>))}
    </div>
  );
}

/** 고객 동의 5종(모두 필수): 전체 동의 + 항목별 체크, 항목마다 본문 펼쳐 보기. 다 체크해야 [동의하고 계속] */
export function ConsentStep({
  documents,
  busy,
  alert,
  onAgree,
}: {
  documents: Doc[];
  busy: boolean;
  alert: ReactNode;
  onAgree: (documentIds: string[]) => void;
}) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const all = documents.length > 0 && documents.every((d) => checked.has(d.id));
  const some = documents.some((d) => checked.has(d.id));
  const toggle = (id: string, on: boolean) =>
    setChecked((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <form
      className={page.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (all) onAgree(documents.map((d) => d.id));
      }}
    >
      <p className={page.note}>
        조회를 시작하기 전에 아래 동의가 필요합니다. 항목을 눌러 내용을 확인할 수 있습니다. 동의하지 않으면 이 링크로
        조회할 수 없고, 그 밖의 불이익은 없습니다.
      </p>
      <Checkbox
        className={styles.all}
        label="전체 동의"
        help="아래 필수 동의 5개에 모두 동의합니다."
        checked={all ? true : some ? 'indeterminate' : false}
        onCheckedChange={(on) => setChecked(on ? new Set(documents.map((d) => d.id)) : new Set())}
      />
      <ul className={styles.list}>
        {documents.map((d) => (
          <li key={d.id}>
            <Checkbox
              label={`[필수] ${CONSENT_TYPE_LABELS[d.consentType]} 동의`}
              checked={checked.has(d.id)}
              onCheckedChange={(on) => toggle(d.id, on)}
            />
            <details className={styles.details}>
              <summary>내용 보기</summary>
              <Body text={d.body} />
            </details>
          </li>
        ))}
      </ul>
      {alert}
      <Button type="submit" block size="lg" loading={busy} disabled={!all}>
        동의하고 계속
      </Button>
    </form>
  );
}
