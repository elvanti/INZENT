// 원본 양식 상세: PDF 위에 배치 칸, 오른쪽에 정보(제목·보험사·태그 편집), 배치 버전(초안·게시), 칸 목록(값 출처)과 규정.
// 칸·목록을 누르면 서로 표시된다. 초안 배치는 화면에서 고친다(끌어 옮기기·폭·추가·속성) — 저장 전까지는 이 화면에만 있다.
import { Button, PageHeader, Panel, Select } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../platform/api';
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
  saveLayout,
} from './api';
import { DocumentInfoPanel } from './components/DocumentInfoPanel';
import { IssueList } from './components/IssueList';
import { ItemInspector } from './components/ItemInspector';
import { LayoutVersions } from './components/LayoutVersions';
import { PdfLayoutView } from './components/PdfLayoutView';
import { RulesPanel } from './components/RulesPanel';
import edit from './components/edit.module.css';
import styles from './components/forms.module.css';
import { moveItem, newItem, resizeItem, usableKinds } from './model/edit';
import { boxesOf } from './model/geometry';
import { KIND_LABEL, sourceLabel } from './model/labels';
import type { FieldMapItem } from './model/types';
import { useLoad } from './useLoad';

type AddKind = Exclude<FieldMapItem['kind'], 'table'>;
/** 칸 목록(자체 스크롤) 안에서만 보이게 한다. scrollIntoView 는 오른쪽 칸과 창까지 스크롤해 편집 창·PDF 가 밀린다 */
function scrollInList(el: HTMLElement) {
  const box = el.parentElement;
  if (!box) return;
  const e = el.getBoundingClientRect();
  const c = box.getBoundingClientRect();
  if (e.top < c.top) box.scrollTop -= c.top - e.top;
  else if (e.bottom > c.bottom) box.scrollTop += e.bottom - c.bottom;
}
/** 폭(w)이 없을 때 화면에 그리는 기본 폭 — geometry.boxesOf 와 같은 값 */
const baseWidth = (f: FieldMapItem) => (f.kind === 'signature' ? 60 : (f.size ?? 10) * 8);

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

  const isDraft = layout.data?.status === 'draft';
  // 저장 전 고친 칸들. null 이면 서버 것 그대로
  const [draft, setDraft] = useState<FieldMapItem[] | null>(null);
  const [adding, setAdding] = useState<AddKind | null>(null);
  const [addKind, setAddKind] = useState<AddKind>('text');
  const [issues, setIssues] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setDraft(null);
    setAdding(null);
  }, [layout.data]);
  useEffect(() => {
    setIssues([]);
    setSaveError(null);
  }, [layoutId]);

  const fields = useMemo(() => draft ?? layout.data?.fieldMap ?? [], [draft, layout.data]);
  const boxes = useMemo(() => fields.flatMap((f, i) => boxesOf(f, i)), [fields]);
  const schema = template.data?.schema;
  const setAt = (i: number, f: FieldMapItem) => setDraft(fields.map((x, k) => (k === i ? f : x)));
  const removeAt = (i: number) => {
    setDraft(fields.filter((_, k) => k !== i));
    setActive(null);
  };
  const duplicateAt = (i: number) => {
    setDraft([...fields.slice(0, i + 1), moveItem(fields[i]!, 6, -6), ...fields.slice(i + 1)]);
    setActive(i + 1);
  };

  // 고른 칸을 방향키로 0.5pt(Shift 5pt)씩, Delete 로 지우기. 입력 칸에 있을 때는 건드리지 않는다
  useEffect(() => {
    if (!isDraft || active === null) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input, textarea, select, [role="combobox"], [role="listbox"]')) return;
      const step = e.shiftKey ? 5 : 0.5;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      const f = fields[active];
      if (!f) return;
      if (d) {
        e.preventDefault();
        setAt(active, moveItem(f, d[0]!, d[1]!));
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeAt(active);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const save = async () => {
    if (!layoutId) return;
    setSaving(true);
    setSaveError(null);
    try {
      const r = await saveLayout(layoutId, fields);
      setIssues(r.issues);
      setRev((x) => x + 1);
    } catch (e) {
      setSaveError(e instanceof ApiError ? e : new ApiError(0, 'error', '저장하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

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
            <PdfLayoutView
              bytes={pdf.data}
              boxes={boxes}
              active={active}
              onPick={setActive}
              edit={
                isDraft
                  ? {
                      adding: adding !== null,
                      onMove: (i, dx, dy) => setAt(i, moveItem(fields[i]!, dx, dy)),
                      onResize: (i, dw) => setAt(i, resizeItem(fields[i]!, dw, baseWidth(fields[i]!))),
                      onAdd: (pg, x, y) => {
                        if (!adding) return;
                        setDraft([...fields, newItem(adding, pg, x, y, schema)]);
                        setActive(fields.length);
                        setAdding(null);
                      },
                    }
                  : undefined
              }
            />
          ) : (
            <p className={styles.muted}>PDF 받는 중…</p>
          )}
        </div>
        <aside className={styles.side}>
          {isDraft ? (
            <Panel title={`배치 편집 (초안 v${layout.data?.version ?? ''})`}>
              <div className={edit.stack}>
                <p className={edit.hint}>
                  칸을 끌어 옮기고, 고른 칸의 오른쪽 아래 손잡이로 폭을 바꿉니다. 방향키 0.5pt(Shift 5pt), Delete 로
                  지웁니다.
                </p>
                <div className={edit.row}>
                  <Select
                    label="새 칸 종류"
                    value={addKind}
                    onValueChange={(v) => v && setAddKind(v as AddKind)}
                    options={usableKinds(schema).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
                  />
                  <Button variant="secondary" onClick={() => setAdding(adding ? null : addKind)}>
                    {adding ? '추가 취소' : 'PDF 를 눌러 칸 추가'}
                  </Button>
                </div>
                <div className={edit.row}>
                  <Button loading={saving} disabled={!draft} onClick={() => void save()}>
                    저장
                  </Button>
                  <Button variant="secondary" disabled={!draft} onClick={() => setDraft(null)}>
                    되돌리기
                  </Button>
                  {draft ? <span className={edit.hint}>저장하지 않은 변경이 있습니다.</span> : null}
                </div>
                {saveError ? <p className={edit.error}>{saveError.message}</p> : null}
                <IssueList issues={saveError?.issues.length ? saveError.issues : issues} />
              </div>
            </Panel>
          ) : null}
          {active !== null && fields[active] ? (
            <Panel title={`칸 ${active + 1}`}>
              <ItemInspector
                item={fields[active]!}
                schema={schema}
                readOnly={!isDraft}
                onChange={(f) => setAt(active, f)}
                onDuplicate={() => duplicateAt(active)}
                onDelete={() => removeAt(active)}
              />
            </Panel>
          ) : null}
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
                        if (el && active === i) scrollInList(el);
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
