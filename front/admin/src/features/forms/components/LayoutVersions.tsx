// 이 원본 PDF 를 쓰는 배치의 버전들: 고르기, 새 버전 초안, 게시(인증 코드), 초안 지우기, 이 PDF 로 새 배치 만들기.
// 템플릿 초안 밑의 배치는 템플릿을 게시할 때 함께 게시된다(여기서 따로 게시하지 않는다).
import { Button, Select } from '@bozone/ui';
import { useEffect, useState } from 'react';
import { ApiError } from '../../../platform/api';
import { createLayoutDraft, deleteLayout, publishLayout } from '../api';
import { STATUS_LABEL, type Insurer, type LayoutSummary, type TemplateSummary } from '../model/types';
import { IssueList } from './IssueList';
import { PublishDialog } from './PublishDialog';
import styles from './edit.module.css';

export function LayoutVersions({
  sha,
  defaultInsurerId,
  layouts,
  templates,
  insurers,
  picked,
  onPick,
  onChanged,
}: {
  sha: string;
  defaultInsurerId: number | null;
  layouts: readonly LayoutSummary[];
  templates: readonly TemplateSummary[];
  insurers: readonly Insurer[];
  picked: string | null;
  onPick: (id: string) => void;
  onChanged: (pickId?: string) => void;
}) {
  const [publishing, setPublishing] = useState<LayoutSummary | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const live = templates.filter((t) => t.status !== 'retired');
  const [tplId, setTplId] = useState('');
  const [insId, setInsId] = useState(defaultInsurerId ? String(defaultInsurerId) : '');
  // 문서 정보가 늦게 오거나 바뀌면 기본 보험사를 맞춘다
  useEffect(() => setInsId(defaultInsurerId ? String(defaultInsurerId) : ''), [defaultInsurerId]);
  const tplOf = (id: string) => templates.find((t) => t.id === id);
  const insurerName = (id: number | null) => (id ? (insurers.find((i) => i.id === id)?.shortName ?? id) : '범용');

  const run = async (fn: () => Promise<{ id?: string } | unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = (await fn()) as { id?: string } | undefined;
      onChanged(r?.id);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'error', '처리하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.stack}>
      {layouts.length === 0 ? <p className={styles.hint}>이 PDF 를 쓰는 배치가 없습니다.</p> : null}
      <ul className={styles.versions}>
        {layouts.map((l) => {
          const t = tplOf(l.templateId);
          return (
            <li key={l.id} className={styles.version} data-active={picked === l.id ? '' : undefined}>
              <span className={styles.status} data-status={l.status}>
                {STATUS_LABEL[l.status] ?? l.status}
              </span>
              <button type="button" className={styles.pick} onClick={() => onPick(l.id)}>
                {t ? `${t.line} v${t.version}` : '템플릿'} · {insurerName(l.insurerId)} · 배치 v{l.version} · 칸{' '}
                {l.fieldCount}
              </button>
              {l.status === 'published' ? (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      createLayoutDraft({ templateId: l.templateId, insurerId: l.insurerId, fromId: l.id }),
                    )
                  }
                >
                  새 버전 초안
                </Button>
              ) : null}
              {l.status === 'draft' &&
              t?.status === 'published' &&
              !layouts.some(
                (o) =>
                  o.status === 'published' &&
                  o.templateId === l.templateId &&
                  o.insurerId === l.insurerId &&
                  o.version > l.version,
              ) ? (
                <Button variant="ghost" disabled={busy} onClick={() => setPublishing(l)}>
                  게시
                </Button>
              ) : null}
              {l.status === 'draft' ? (
                <Button variant="ghost" disabled={busy} onClick={() => void run(() => deleteLayout(l.id))}>
                  삭제
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className={styles.row}>
        <Select
          label="새 배치: 템플릿"
          value={tplId}
          onValueChange={setTplId}
          options={live.map((t) => ({
            value: t.id,
            label: `${t.line} v${t.version} (${STATUS_LABEL[t.status] ?? t.status})`,
          }))}
        />
        <Select
          label="보험사"
          value={insId}
          onValueChange={setInsId}
          placeholder="범용(자체 서식)"
          options={insurers.map((i) => ({ value: String(i.id), label: i.name }))}
        />
        <Button
          variant="secondary"
          disabled={!tplId || busy}
          onClick={() =>
            void run(() =>
              createLayoutDraft({ templateId: tplId, insurerId: insId ? Number(insId) : null, basePdfSha256: sha }),
            )
          }
        >
          이 PDF 로 배치 만들기
        </Button>
      </div>
      {error ? (
        <>
          <p className={styles.error}>{error.message}</p>
          <IssueList issues={error.issues} />
        </>
      ) : null}
      <PublishDialog
        open={publishing !== null}
        title={`배치 v${publishing?.version ?? ''} 게시`}
        onClose={() => setPublishing(null)}
        onConfirm={async (code) => {
          await publishLayout(publishing!.id, code);
          onChanged(publishing!.id);
        }}
      >
        <p className={styles.hint}>같은 보험사의 이전 게시 배치는 폐기됩니다.</p>
      </PublishDialog>
    </div>
  );
}
