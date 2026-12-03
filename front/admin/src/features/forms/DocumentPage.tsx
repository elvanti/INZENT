// 원본 양식 상세: PDF 위에 배치 칸, 오른쪽에 정보(제목·보험사·태그 편집), 배치 버전(초안·게시), 칸 목록(값 출처)과 규정.
// 칸·목록을 누르면 서로 표시된다.
import { Button, PageHeader, Panel } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { useMemo, useState } from 'react';
import { go } from '../../platform/route';
import {
  fetchDocuments,
  fetchInsurers,
  fetchLayout,
  fetchLayouts,
  fetchPdf,
  fetchTags,
  fetchTemplate,
  fetchTemplates,
} from './api';
import { DocumentInfoPanel } from './components/DocumentInfoPanel';
import { LayoutVersions } from './components/LayoutVersions';
import { PdfLayoutView } from './components/PdfLayoutView';
import { RulesPanel } from './components/RulesPanel';
import styles from './components/forms.module.css';
import { boxesOf } from './model/geometry';
import { KIND_LABEL, sourceLabel } from './model/labels';
import { useLoad } from './useLoad';

export function DocumentPage({ sha }: { sha: string }) {
  // 편집하면 rev 를 올려 목록을 다시 받는다
  const [rev, setRev] = useState(0);
  const docs = useLoad(fetchDocuments, [rev]);
  const layouts = useLoad(fetchLayouts, [rev]);
  const templates = useLoad(fetchTemplates, [rev]);
  const insurers = useLoad(fetchInsurers, []);
  const tags = useLoad(fetchTags, [rev]);
  const pdf = useLoad(() => fetchPdf(sha), [sha]);
  const doc = docs.data?.find((d) => d.sha256 === sha);
  const mine = (layouts.data ?? []).filter((l) => l.basePdfSha256 === sha);
  const [picked, setPicked] = useState<string | null>(null);
  const layoutId = picked ?? mine[0]?.id ?? null;
  const layout = useLoad(() => (layoutId ? fetchLayout(layoutId) : Promise.resolve(null)), [layoutId, rev]);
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
        description="원본 PDF 와 배치를 보고, 정보·태그를 고치고, 배치 새 버전을 만들어 게시합니다."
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
          {doc ? (
            <DocumentInfoPanel
              doc={doc}
              insurers={insurers.data ?? []}
              tags={tags.data ?? []}
              onSaved={() => setRev((r) => r + 1)}
            />
          ) : null}
          <Panel title="배치">
            <LayoutVersions
              sha={sha}
              defaultInsurerId={doc?.insurerId ?? null}
              layouts={mine}
              templates={templates.data ?? []}
              insurers={insurers.data ?? []}
              picked={layoutId}
              onPick={(id) => {
                setPicked(id);
                setActive(null);
              }}
              onChanged={(id) => {
                if (id) setPicked(id);
                setRev((r) => r + 1);
              }}
            />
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
