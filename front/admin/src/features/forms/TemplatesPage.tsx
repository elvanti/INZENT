// 청구 템플릿(규정) 버전: 업권별 목록, 새 버전 초안(보험사별 최신 게시 배치를 함께 복사), 게시(인증 코드), 초안 지우기.
// 템플릿을 게시하면 그 밑 배치 초안도 함께 게시되고, 같은 업권의 이전 게시 템플릿은 폐기된다.
import { Button, PageHeader, Panel } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { useMemo, useState } from 'react';
import { ApiError } from '../../platform/api';
import { createTemplateDraft, deleteTemplate, fetchTemplate, fetchTemplates, publishTemplate } from './api';
import { IssueList } from './components/IssueList';
import { PublishDialog } from './components/PublishDialog';
import { RulesPanel } from './components/RulesPanel';
import edit from './components/edit.module.css';
import styles from './components/forms.module.css';
import { STATUS_LABEL, type TemplateSummary } from './model/types';
import { useLoad } from './useLoad';

export function TemplatesPage() {
  const [rev, setRev] = useState(0);
  const list = useLoad(fetchTemplates, [rev]);
  const [viewing, setViewing] = useState<string | null>(null);
  const detail = useLoad(() => (viewing ? fetchTemplate(viewing) : Promise.resolve(null)), [viewing, rev]);
  const [publishing, setPublishing] = useState<TemplateSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const byLine = useMemo(() => {
    const m = new Map<string, TemplateSummary[]>();
    for (const t of list.data ?? []) m.set(t.line, [...(m.get(t.line) ?? []), t]);
    return [...m].map(([line, ts]) => [line, ts.sort((a, b) => b.version - a.version)] as const);
  }, [list.data]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setRev((r) => r + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'error', '처리하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={page.stack}>
      <PageHeader
        title="청구 템플릿"
        description="업권별 입력 규정의 버전입니다. 새 버전 초안을 만들면 보험사별 최신 게시 배치가 함께 복사됩니다."
      />
      {error ? (
        <Panel title="처리하지 못했습니다">
          <p className={edit.error}>{error.message}</p>
          <IssueList issues={error.issues} />
        </Panel>
      ) : null}
      {list.error ? <p className={styles.error}>{list.error}</p> : null}
      {byLine.map(([line, ts]) => {
        const latestPublished = ts.find((t) => t.status === 'published');
        const hasDraft = ts.some((t) => t.status === 'draft');
        return (
          <Panel
            key={line}
            title={line}
            actions={
              latestPublished && !hasDraft ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run(() => createTemplateDraft(latestPublished.id))}
                >
                  새 버전 초안
                </Button>
              ) : null
            }
          >
            <ul className={edit.versions}>
              {ts.map((t) => (
                <li key={t.id} className={edit.version} data-active={viewing === t.id ? '' : undefined}>
                  <span className={edit.status} data-status={t.status}>
                    {STATUS_LABEL[t.status] ?? t.status}
                  </span>
                  <button
                    type="button"
                    className={edit.pick}
                    onClick={() => setViewing(viewing === t.id ? null : t.id)}
                  >
                    v{t.version} · 배치 {t.layoutCount}
                    {t.publishedAt ? ` · ${new Date(t.publishedAt).toLocaleDateString('ko-KR')} 게시` : ''}
                  </button>
                  {t.status === 'draft' ? (
                    <>
                      {(latestPublished?.version ?? -1) < t.version ? (
                        <Button variant="ghost" disabled={busy} onClick={() => setPublishing(t)}>
                          게시
                        </Button>
                      ) : null}
                      <Button variant="ghost" disabled={busy} onClick={() => void run(() => deleteTemplate(t.id))}>
                        삭제
                      </Button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
            {viewing && ts.some((t) => t.id === viewing) && detail.data ? (
              <div className={edit.stack}>
                <p className={styles.muted}>{detail.data.schema.title}</p>
                <RulesPanel schema={detail.data.schema} />
              </div>
            ) : null}
          </Panel>
        );
      })}
      <PublishDialog
        open={publishing !== null}
        title={`${publishing?.line ?? ''} v${publishing?.version ?? ''} 게시`}
        onClose={() => setPublishing(null)}
        onConfirm={async (code) => {
          await publishTemplate(publishing!.id, code);
          setRev((r) => r + 1);
        }}
      >
        <p className={edit.hint}>
          이 템플릿 밑의 배치 초안 {publishing?.layoutCount ?? 0}개가 함께 게시되고, 같은 업권의 이전 게시 템플릿은
          폐기됩니다.
        </p>
      </PublishDialog>
    </div>
  );
}
