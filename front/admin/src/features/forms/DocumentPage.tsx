// 원본 양식 상세: PDF 위에 배치 칸, 오른쪽에 칸 목록(값 출처)과 규정. 칸·목록을 누르면 서로 표시된다.
import { Button, PageHeader, Panel } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { useMemo, useState } from 'react';
import { go } from '../../platform/route';
import { fetchDocuments, fetchLayout, fetchLayouts, fetchPdf, fetchTemplate } from './api';
import { PdfLayoutView } from './components/PdfLayoutView';
import { RulesPanel } from './components/RulesPanel';
import styles from './components/forms.module.css';
import { boxesOf } from './model/geometry';
import { KIND_LABEL, sourceLabel } from './model/labels';
import { useLoad } from './useLoad';

export function DocumentPage({ sha }: { sha: string }) {
  const docs = useLoad(fetchDocuments, []);
  const layouts = useLoad(fetchLayouts, []);
  const pdf = useLoad(() => fetchPdf(sha), [sha]);
  const doc = docs.data?.find((d) => d.sha256 === sha);
  const mine = (layouts.data ?? []).filter((l) => l.basePdfSha256 === sha);
  const [picked, setPicked] = useState<string | null>(null);
  const layoutId = picked ?? mine[0]?.id ?? null;
  const layout = useLoad(() => (layoutId ? fetchLayout(layoutId) : Promise.resolve(null)), [layoutId]);
  const template = useLoad(
    () => (layout.data ? fetchTemplate(layout.data.templateId) : Promise.resolve(null)),
    [layout.data?.templateId],
  );
  const [active, setActive] = useState<number | null>(null);
  const [tab, setTab] = useState<'fields' | 'rules'>('fields');

  const fields = layout.data?.fieldMap ?? [];
  const boxes = useMemo(() => fields.flatMap((f, i) => boxesOf(f, i)), [fields]);
  const schema = template.data?.schema;

  return (
    <div className={page.stack}>
      <PageHeader
        title={doc?.title ?? '원본 양식'}
        description={doc ? `${doc.tags.join(' · ')}` : undefined}
        actions={
          <Button variant="secondary" onClick={() => go('documents')}>
            목록
          </Button>
        }
      />
      <div className={styles.split}>
        <div>
          {pdf.error ? (
            <p className={styles.error}>{pdf.error}</p>
          ) : pdf.data ? (
            <PdfLayoutView bytes={pdf.data} boxes={boxes} active={active} onPick={setActive} />
          ) : (
            <p className={styles.muted}>PDF 받는 중…</p>
          )}
        </div>
        <aside className={styles.side}>
          <Panel title="배치">
            {mine.length === 0 ? (
              <p className={styles.muted}>이 PDF 를 쓰는 배치가 없습니다.</p>
            ) : (
              <select
                className={styles.select}
                aria-label="배치 고르기"
                value={layoutId ?? ''}
                onChange={(e) => {
                  setPicked(e.target.value);
                  setActive(null);
                }}
              >
                {mine.map((l) => (
                  <option key={l.id} value={l.id}>
                    v{l.version} · {l.status} · 칸 {l.fieldCount}
                  </option>
                ))}
              </select>
            )}
            {schema ? (
              <p className={styles.muted}>
                규정: {schema.title} ({template.data?.line} v{template.data?.version})
              </p>
            ) : null}
          </Panel>
          {layout.data ? (
            <Panel
              title={tab === 'fields' ? `칸 ${fields.length}개` : '규정'}
              actions={
                <Button variant="ghost" onClick={() => setTab(tab === 'fields' ? 'rules' : 'fields')}>
                  {tab === 'fields' ? '규정 보기' : '칸 보기'}
                </Button>
              }
            >
              {tab === 'rules' && schema ? (
                <RulesPanel schema={schema} />
              ) : (
                <ul className={styles.fieldList}>
                  {fields.map((f, i) => (
                    <li
                      key={i}
                      className={styles.fieldItem}
                      data-active={active === i ? '' : undefined}
                      ref={(el) => {
                        if (el && active === i) el.scrollIntoView({ block: 'nearest' });
                      }}
                      onClick={() => setActive(i)}
                    >
                      <span className={styles.kind}>{KIND_LABEL[f.kind] ?? f.kind}</span>
                      <span>{sourceLabel(f, schema)}</span>
                      <span className={styles.kind}>{f.page}쪽</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
