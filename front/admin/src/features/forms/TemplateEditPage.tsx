// 청구 템플릿(규정) 편집: 왼쪽은 구조(기본 정보·당사자·구역·항목), 오른쪽은 고른 것의 속성. 초안만 고칠 수 있다.
// 고친 내용은 저장 전까지 이 화면에만 있고, 서버와 같은 검사를 화면에서 바로 돌려 보여 준다.
// 저장 응답의 문제(밑의 배치 초안과 맞지 않는 칸 포함)는 따로 보여 준다.
import { Button, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../platform/api';
import { go } from '../../platform/route';
import { fetchTemplate, fetchTemplates, saveTemplate } from './api';
import { IssueList } from './components/IssueList';
import { FieldInspector, HeaderInspector, PartyInspector, SectionInspector } from './components/TemplateInspectors';
import edit from './components/edit.module.css';
import styles from './components/forms.module.css';
import {
  addField,
  addParty,
  addSection,
  changePartyRole,
  FIELD_TYPE_LABEL,
  move,
  moveField,
  removeParty,
  removeSection,
  renameField,
  renameSection,
  templateIssues,
  type Tpl,
} from './model/template-edit';
import { STATUS_LABEL } from './model/types';
import { useLoad } from './useLoad';

type Pick =
  | { kind: 'header' }
  | { kind: 'section'; key: string }
  | { kind: 'field'; key: string }
  | { kind: 'party'; role: string };

export function TemplateEditPage({ id }: { id: string }) {
  const [rev, setRev] = useState(0);
  const detail = useLoad(() => fetchTemplate(id), [id, rev]);
  const list = useLoad(fetchTemplates, []);
  const line = detail.data?.line;
  // 이전 게시본(같은 업권의 최신 게시) — 그때 있던 항목 key 는 잠근다
  const publishedId = (list.data ?? [])
    .filter((t) => t.line === line && t.status === 'published' && t.id !== id)
    .sort((a, b) => b.version - a.version)[0]?.id;
  const published = useLoad(() => (publishedId ? fetchTemplate(publishedId) : Promise.resolve(null)), [publishedId]);
  const lockedKeys = useMemo(() => new Set((published.data?.schema.fields ?? []).map((f) => f.key)), [published.data]);

  const [draft, setDraft] = useState<Tpl | null>(null);
  const [pick, setPick] = useState<Pick>({ kind: 'header' });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  useEffect(() => setDraft(null), [detail.data]);

  const base = detail.data?.schema as unknown as Tpl | undefined;
  const tpl = draft ?? base;
  const editable = detail.data?.status === 'draft';
  const issues = useMemo(() => (tpl ? templateIssues(tpl) : []), [tpl]);
  // 저장 응답에서 화면 검사에 없는 것(배치 초안 대조 결과)만 따로 보인다
  const savedExtra = (saved ?? []).filter((m) => !issues.includes(m));

  // 고치지 않은 채로 나가면 잃는다는 것을 브라우저가 묻게 한다
  useEffect(() => {
    if (!draft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft]);

  if (detail.error) return <p className={styles.error}>{detail.error}</p>;
  if (!tpl || !detail.data) return <p className={styles.muted}>불러오는 중…</p>;
  const t = tpl;
  const update = (next: Tpl) => {
    setDraft(next);
    setSaved(null);
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const r = await saveTemplate(id, t);
      setSaved(r.issues);
      setRev((x) => x + 1);
    } catch (e) {
      setSaveError(e instanceof ApiError ? e : new ApiError(0, 'error', '저장하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const inspector = (() => {
    if (pick.kind === 'header') return <HeaderInspector tpl={t} onChange={update} />;
    if (pick.kind === 'section') {
      const i = t.sections.findIndex((s) => s.key === pick.key);
      const s = t.sections[i];
      if (!s) return null;
      return (
        <SectionInspector
          section={s}
          fieldCount={t.fields.filter((f) => f.section === s.key).length}
          onChange={(n) => update({ ...t, sections: t.sections.map((x, k) => (k === i ? n : x)) })}
          onRename={(key) => {
            if (!key || t.sections.some((x) => x.key === key)) return;
            update(renameSection(t, s.key, key));
            setPick({ kind: 'section', key });
          }}
          onMove={(d) => update({ ...t, sections: move(t.sections, i, d) })}
          onDelete={() => {
            update(removeSection(t, s.key));
            setPick({ kind: 'header' });
          }}
        />
      );
    }
    if (pick.kind === 'field') {
      const f = t.fields.find((x) => x.key === pick.key);
      if (!f) return null;
      return (
        <FieldInspector
          field={f}
          tpl={t}
          keyLocked={lockedKeys.has(f.key)}
          onChange={(n) => update({ ...t, fields: t.fields.map((x) => (x.key === f.key ? n : x)) })}
          onRename={(key) => {
            if (!key || t.fields.some((x) => x.key === key)) return;
            update(renameField(t, f.key, key));
            setPick({ kind: 'field', key });
          }}
          onMove={(d) => update(moveField(t, f.key, d))}
          onDelete={() => {
            update({ ...t, fields: t.fields.filter((x) => x.key !== f.key) });
            setPick({ kind: 'section', key: f.section });
          }}
        />
      );
    }
    const i = t.parties.findIndex((p) => p.role === pick.role);
    const p = t.parties[i];
    if (!p) return null;
    return (
      <PartyInspector
        party={p}
        tpl={t}
        onChange={(n) => update({ ...t, parties: t.parties.map((x, k) => (k === i ? n : x)) })}
        onRole={(role) => {
          update(changePartyRole(t, p.role, role));
          setPick({ kind: 'party', role });
        }}
        onMove={(d) => update({ ...t, parties: move(t.parties, i, d) })}
        onDelete={() => {
          update(removeParty(t, p.role));
          setPick({ kind: 'header' });
        }}
      />
    );
  })();

  const on = (p: Pick) => (JSON.stringify(p) === JSON.stringify(pick) ? '' : undefined);

  return (
    <div className={page.stack}>
      <PageHeader
        title={`${t.title} · ${detail.data.line} v${detail.data.version}`}
        description={
          editable
            ? '초안입니다. 고친 뒤 저장하고, 템플릿 목록에서 게시합니다.'
            : `${STATUS_LABEL[detail.data.status] ?? detail.data.status} 버전은 고칠 수 없습니다. 목록에서 새 버전 초안을 만드세요.`
        }
        actions={
          <div className={edit.row}>
            {editable ? (
              <>
                <Button loading={saving} disabled={!draft} onClick={() => void save()}>
                  저장
                </Button>
                <Button variant="secondary" disabled={!draft} onClick={() => setDraft(null)}>
                  되돌리기
                </Button>
              </>
            ) : null}
            <Button variant="secondary" onClick={() => go('templates')}>
              목록
            </Button>
          </div>
        }
      />
      <div className={edit.editor}>
        <Panel title="구조">
          <ul className={edit.tree}>
            <li>
              <button
                type="button"
                className={edit.node}
                data-active={on({ kind: 'header' })}
                onClick={() => setPick({ kind: 'header' })}
              >
                기본 정보
              </button>
            </li>
            <li className={edit.group}>
              <span className={edit.groupTitle}>당사자</span>
              <ul>
                {t.parties.map((p) => (
                  <li key={p.role}>
                    <button
                      type="button"
                      className={edit.node}
                      data-active={on({ kind: 'party', role: p.role })}
                      onClick={() => setPick({ kind: 'party', role: p.role })}
                    >
                      {p.label}
                      <span className={edit.meta}>
                        {p.required ? '필수' : p.required_when ? '조건부' : ''}
                        {p.signature ? ' · 서명' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {editable ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const next = addParty(t);
                    update(next);
                    const added = next.parties[next.parties.length - 1];
                    if (added && next !== t) setPick({ kind: 'party', role: added.role });
                  }}
                >
                  당사자 추가
                </Button>
              ) : null}
            </li>
            {t.sections.map((s) => (
              <li key={s.key} className={edit.group}>
                <button
                  type="button"
                  className={edit.groupTitle}
                  data-active={on({ kind: 'section', key: s.key })}
                  onClick={() => setPick({ kind: 'section', key: s.key })}
                >
                  {s.label}
                </button>
                <ul>
                  {t.fields
                    .filter((f) => f.section === s.key)
                    .map((f) => (
                      <li key={f.key}>
                        <button
                          type="button"
                          className={edit.node}
                          data-active={on({ kind: 'field', key: f.key })}
                          data-deprecated={f.deprecated ? '' : undefined}
                          onClick={() => setPick({ kind: 'field', key: f.key })}
                        >
                          {f.label}
                          <span className={edit.meta}>
                            {FIELD_TYPE_LABEL[f.type]}
                            {f.required ? ' · 필수' : f.required_when ? ' · 조건부 필수' : ''}
                            {f.visible_when ? ' · 조건부 표시' : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
                {editable ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const r = addField(t, s.key);
                      update(r.tpl);
                      setPick({ kind: 'field', key: r.key });
                    }}
                  >
                    항목 추가
                  </Button>
                ) : null}
              </li>
            ))}
            {editable ? (
              <li>
                <Button
                  variant="secondary"
                  onClick={() => {
                    const next = addSection(t);
                    update(next);
                    setPick({ kind: 'section', key: next.sections[next.sections.length - 1]!.key });
                  }}
                >
                  구역 추가
                </Button>
              </li>
            ) : null}
          </ul>
        </Panel>
        <div className={edit.stack}>
          <Panel title="속성">
            <fieldset className={edit.inspector} disabled={!editable}>
              {inspector}
            </fieldset>
          </Panel>
          <Panel title={issues.length ? `검사: 문제 ${issues.length}개` : '검사: 문제 없음'}>
            {issues.length ? (
              <IssueList issues={issues} />
            ) : (
              <p className={edit.hint}>서버와 같은 규칙으로 화면에서 검사했습니다.</p>
            )}
            {draft ? <p className={edit.hint}>저장하지 않은 변경이 있습니다.</p> : null}
            {saveError ? (
              <>
                <p className={edit.error}>{saveError.message}</p>
                <IssueList issues={saveError.issues} />
              </>
            ) : null}
            {saved ? (
              savedExtra.length ? (
                <>
                  <p className={edit.hint}>저장했습니다. 밑의 배치 초안과 맞지 않는 곳:</p>
                  <IssueList issues={savedExtra} />
                </>
              ) : (
                <p className={edit.hint}>
                  {saved.length
                    ? '저장했습니다. 위 문제를 고치면 밑의 배치 초안과도 대조합니다.'
                    : '저장했습니다. 밑의 배치 초안과도 맞습니다.'}
                </p>
              )
            ) : null}
          </Panel>
        </div>
      </div>
    </div>
  );
}
