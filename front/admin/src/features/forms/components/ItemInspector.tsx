// 고른 칸의 속성: 종류·값 출처·쪽·좌표·폭·글자 크기, 종류별(체크 값·칸 수·줄 수), 반복 행 표(줄·칸 JSON).
import { Button, Select, TextField } from '@bozone/ui';
import { useEffect, useState } from 'react';
import { changeKind, checkValues, sourceOptions, usableKinds } from '../model/edit';
import { KIND_LABEL } from '../model/labels';
import type { FieldMapItem, TemplateSchema } from '../model/types';
import styles from './edit.module.css';

type SimpleKind = Exclude<FieldMapItem['kind'], 'table'>;

/** 숫자 칸: 비우면 undefined(속성을 뺀다) */
function Num({
  label,
  value,
  onChange,
  step = 0.5,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: number;
}) {
  return (
    <TextField
      label={label}
      type="number"
      step={step}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  );
}

/** JSON 속성(표의 칸·거르기): 맞는 JSON 일 때만 반영 */
function JsonField({ label, value, onChange }: { label: string; value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value ?? null, null, 1));
  const [bad, setBad] = useState(false);
  useEffect(() => setText(JSON.stringify(value ?? null, null, 1)), [value]);
  return (
    <label className={styles.file}>
      <span>{label}</span>
      <textarea
        className={styles.code}
        rows={8}
        value={text}
        data-invalid={bad ? '' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          try {
            onChange(JSON.parse(e.target.value));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
    </label>
  );
}

export function ItemInspector({
  item,
  schema,
  readOnly,
  onChange,
  onDuplicate,
  onDelete,
}: {
  item: FieldMapItem;
  schema: TemplateSchema | undefined;
  readOnly: boolean;
  onChange: (next: FieldMapItem) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const set = <K extends keyof FieldMapItem>(k: K, v: FieldMapItem[K]) => {
    const next = { ...item, [k]: v };
    if (v === undefined) delete next[k];
    onChange(next);
  };
  const sources = sourceOptions(schema, item.kind);
  const sourceList = sources.some((o) => o.value === item.source)
    ? sources
    : [{ value: item.source, label: `${item.source} (템플릿에 없음)` }, ...sources];
  const values = item.kind === 'check' ? checkValues(schema, item.source) : [];

  return (
    <fieldset className={styles.inspector} disabled={readOnly}>
      {item.kind === 'table' ? (
        <p className={styles.hint}>
          {KIND_LABEL.table}: 줄 기준선(rows)과 칸(columns)을 고칩니다. 끌어서 표 전체를 옮길 수 있습니다.
        </p>
      ) : (
        <Select
          label="종류"
          value={item.kind}
          placeholder="종류"
          onValueChange={(v) => v && onChange(changeKind(item, v as SimpleKind, schema))}
          options={usableKinds(schema).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
        />
      )}
      <Select
        label="값 출처"
        value={item.source}
        placeholder="고르기"
        onValueChange={(v) => {
          if (!v) return;
          // 체크 칸은 출처가 바뀌면 그 출처의 첫 선택지로
          const first = item.kind === 'check' ? checkValues(schema, v)[0]?.value : undefined;
          onChange({ ...item, source: v, ...(item.kind === 'check' ? { value: first } : {}) });
        }}
        options={sourceList}
      />
      {item.kind === 'check' ? (
        values.length ? (
          <Select
            label="이 값일 때 표시"
            value={item.value ?? ''}
            placeholder="(값 없음: 채워지면 표시)"
            onValueChange={(v) => set('value', v || undefined)}
            options={values}
          />
        ) : (
          <TextField
            label="이 값일 때 표시"
            value={item.value ?? ''}
            onChange={(e) => set('value', e.target.value || undefined)}
          />
        )
      ) : null}
      <div className={styles.grid}>
        <Num label="쪽" step={1} value={item.page} onChange={(v) => set('page', Math.max(1, Math.round(v ?? 1)))} />
        <Num label="글자 크기" value={item.size} onChange={(v) => set('size', v)} />
        {item.kind !== 'table' ? (
          <>
            <Num label="x(pt)" value={item.x} onChange={(v) => set('x', Math.max(0, v ?? 0))} />
            <Num label="y(pt, 아래에서)" value={item.y} onChange={(v) => set('y', Math.max(0, v ?? 0))} />
          </>
        ) : null}
        {item.kind !== 'check' && item.kind !== 'table' ? (
          <Num label="폭 w(pt)" value={item.w} onChange={(v) => set('w', v)} />
        ) : null}
        {item.kind === 'digits' ? (
          <>
            <Num label="칸 수" step={1} value={item.cells} onChange={(v) => set('cells', v ?? 1)} />
            <Num label="앞에서 건너뛸 숫자" step={1} value={item.skip} onChange={(v) => set('skip', v)} />
          </>
        ) : null}
        {item.kind === 'text' ? (
          <Num label="최대 줄 수(2~4)" step={1} value={item.lines} onChange={(v) => set('lines', v)} />
        ) : null}
      </div>
      {item.kind === 'table' ? (
        <>
          <TextField
            label="줄 기준선 y(쉼표로)"
            value={(item.rows ?? []).join(', ')}
            onChange={(e) =>
              set(
                'rows',
                e.target.value
                  .split(',')
                  .map((x) => Number(x.trim()))
                  .filter((x) => Number.isFinite(x)),
              )
            }
          />
          <JsonField
            label="칸(columns)"
            value={item.columns}
            onChange={(v) => set('columns', v as FieldMapItem['columns'])}
          />
          <JsonField
            label="거르기(match, 없으면 null)"
            value={item.match ?? null}
            onChange={(v) => set('match', (v ?? undefined) as FieldMapItem['match'])}
          />
        </>
      ) : null}
      <div className={styles.row}>
        <Button variant="secondary" onClick={onDuplicate}>
          복제
        </Button>
        <Button variant="secondary" onClick={onDelete}>
          삭제
        </Button>
      </div>
    </fieldset>
  );
}
