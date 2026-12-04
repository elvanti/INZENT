// 원본 양식 정보 고치기: 제목·보험사·태그. 태그 사전에 없는 것은 여기서 새로 만든다.
import { Button, Panel, Select, TextField } from '@inzent/ui';
import { useEffect, useState } from 'react';
import { createTag, editDocument } from '../api';
import type { FormDocument, Insurer, Tag } from '../model/types';
import styles from './edit.module.css';
import list from './forms.module.css';

export function DocumentInfoPanel({
  doc,
  insurers,
  tags,
  onSaved,
}: {
  doc: FormDocument;
  insurers: readonly Insurer[];
  tags: readonly Tag[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(doc.title);
  const [insurerId, setInsurerId] = useState(doc.insurerId ? String(doc.insurerId) : '');
  const [on, setOn] = useState<Set<string>>(new Set(doc.tags));
  const [nt, setNt] = useState({ group: '', key: '', label: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setTitle(doc.title);
    setInsurerId(doc.insurerId ? String(doc.insurerId) : '');
    setOn(new Set(doc.tags));
  }, [doc]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const ok = await run(() =>
      editDocument(doc.sha256, {
        title: title.trim(),
        insurerId: insurerId ? Number(insurerId) : null,
        tags: [...on],
      }),
    );
    if (ok) {
      setEditing(false);
      onSaved();
    }
  };
  const addTag = async () => {
    const ok = await run(() => createTag({ group: nt.group.trim(), key: nt.key.trim(), label: nt.label.trim() }));
    if (ok) {
      setOn((s) => new Set(s).add(`${nt.group.trim()}:${nt.key.trim()}`));
      setNt({ group: '', key: '', label: '' });
      onSaved();
    }
  };
  const toggle = (k: string) =>
    setOn((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  if (!editing)
    return (
      <Panel
        title="정보"
        actions={
          <Button variant="ghost" onClick={() => setEditing(true)}>
            고치기
          </Button>
        }
      >
        <p>{doc.title}</p>
        <p className={list.muted}>
          {insurers.find((i) => i.id === doc.insurerId)?.name ?? '공통 서식'} ·{' '}
          {doc.bytes ? `${Math.round(doc.bytes / 1024)}KB` : '크기 모름'}
        </p>
      </Panel>
    );
  return (
    <Panel title="정보 고치기">
      <div className={styles.stack}>
        <TextField label="제목" required value={title} onChange={(e) => setTitle(e.target.value)} />
        <Select
          label="보험사"
          value={insurerId}
          onValueChange={setInsurerId}
          placeholder="공통 서식"
          options={insurers.map((i) => ({ value: String(i.id), label: i.name }))}
        />
        <div className={list.tags}>
          {tags.map((t) => {
            const k = `${t.group}:${t.key}`;
            return (
              <button
                key={k}
                type="button"
                className={list.chip}
                data-on={on.has(k) ? '' : undefined}
                onClick={() => toggle(k)}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className={styles.newTag}>
          <TextField
            label="새 태그 묶음"
            placeholder="doc"
            value={nt.group}
            onChange={(e) => setNt({ ...nt, group: e.target.value })}
          />
          <TextField
            label="키"
            placeholder="proxy"
            value={nt.key}
            onChange={(e) => setNt({ ...nt, key: e.target.value })}
          />
          <TextField
            label="이름"
            placeholder="위임장"
            value={nt.label}
            onChange={(e) => setNt({ ...nt, label: e.target.value })}
          />
          <Button
            variant="secondary"
            disabled={!nt.group || !nt.key || !nt.label || busy}
            onClick={() => void addTag()}
          >
            추가
          </Button>
        </div>
        {error ? <p className={styles.error}>{error}</p> : null}
        <div className={styles.row}>
          <Button loading={busy} disabled={!title.trim()} onClick={() => void save()}>
            저장
          </Button>
          <Button variant="secondary" onClick={() => setEditing(false)}>
            취소
          </Button>
        </div>
      </div>
    </Panel>
  );
}
