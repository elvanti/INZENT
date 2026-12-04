// 원본 양식 목록: 태그(묶음별)로 거르고 제목으로 찾는다. 행을 누르면 상세(PDF·배치). PDF 를 새로 올릴 수 있다.
import { Button, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useMemo, useState } from 'react';
import { go } from '../../platform/route';
import { fetchDocuments, fetchInsurers, fetchTags } from './api';
import styles from './components/forms.module.css';
import { UploadDialog } from './components/UploadDialog';
import { useLoad } from './useLoad';

const GROUP_LABEL: Record<string, string> = { line: '업권', doc: '서류', insurer_kind: '보험사 종류', state: '상태' };

export function DocumentsPage() {
  const docs = useLoad(fetchDocuments, []);
  const tags = useLoad(fetchTags, []);
  const insurers = useLoad(fetchInsurers, []);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [uploading, setUploading] = useState(false);

  const groups = useMemo(() => {
    const m = new Map<string, { key: string; label: string }[]>();
    for (const t of tags.data ?? [])
      m.set(t.group, [...(m.get(t.group) ?? []), { key: `${t.group}:${t.key}`, label: t.label }]);
    return [...m];
  }, [tags.data]);
  const tagLabel = useMemo(() => new Map((tags.data ?? []).map((t) => [`${t.group}:${t.key}`, t.label])), [tags.data]);
  const insurerName = useMemo(() => new Map((insurers.data ?? []).map((i) => [i.id, i.shortName])), [insurers.data]);

  // 같은 묶음 안은 '또는', 묶음끼리는 '그리고'
  const rows = (docs.data ?? []).filter((d) => {
    if (q && !d.title.includes(q.trim())) return false;
    for (const [g] of groups) {
      const picked = [...on].filter((k) => k.startsWith(`${g}:`));
      if (picked.length && !picked.some((k) => d.tags.includes(k))) return false;
    }
    return true;
  });
  const toggle = (k: string) =>
    setOn((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className={page.stack}>
      <PageHeader
        title="원본 양식"
        description="보험사 원본 PDF 와 그 위에 찍히는 배치(칸 좌표)를 보고 고칩니다."
        actions={<Button onClick={() => setUploading(true)}>PDF 올리기</Button>}
      />
      <UploadDialog
        open={uploading}
        insurers={insurers.data ?? []}
        onClose={() => setUploading(false)}
        onDone={(sha) => go(`documents/${sha}`)}
      />
      <Panel title="거르기">
        <div className={styles.filters}>
          {groups.map(([g, list]) => (
            <div key={g} className={styles.group}>
              <span className={styles.groupName}>{GROUP_LABEL[g] ?? g}</span>
              {list.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={styles.chip}
                  data-on={on.has(t.key) ? '' : undefined}
                  onClick={() => toggle(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          ))}
          <input
            className={`${styles.select} ${styles.search}`}
            placeholder="제목으로 찾기"
            aria-label="제목으로 찾기"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </Panel>
      <Panel title={`양식 ${rows.length}개`}>
        {docs.error ? <p className={styles.error}>{docs.error}</p> : null}
        {!docs.data && !docs.error ? <p className={styles.muted}>불러오는 중…</p> : null}
        {docs.data ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>제목</th>
                <th>보험사</th>
                <th>태그</th>
                <th>배치</th>
                <th>크기</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.sha256} onClick={() => go(`documents/${d.sha256}`)}>
                  <td>{d.title}</td>
                  <td>
                    {d.insurerId ? (
                      (insurerName.get(d.insurerId) ?? d.insurerId)
                    ) : (
                      <span className={styles.muted}>공통</span>
                    )}
                  </td>
                  <td>
                    <div className={styles.tags}>
                      {d.tags.map((t) => (
                        <span key={t} className={styles.tag} data-warn={t === 'state:unused' ? '' : undefined}>
                          {tagLabel.get(t) ?? t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>{d.layoutCount || <span className={styles.muted}>없음</span>}</td>
                  <td className={styles.muted}>{d.bytes ? `${Math.round(d.bytes / 1024)}KB` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Panel>
    </div>
  );
}
