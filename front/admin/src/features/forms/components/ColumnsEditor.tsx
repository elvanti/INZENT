// 반복 행(rows) 항목의 칸 정의: key·이름·종류·필수·최대 글자 수, 선택형 칸은 선택지.
import { Button, Checkbox, Select, TextField } from '@bozone/ui';
import { ROW_COLUMN_TYPES, type RowColumn } from '@bozone/shared';
import { FIELD_TYPE_LABEL, move } from '../model/template-edit';
import { OptionsEditor } from './OptionsEditor';
import styles from './edit.module.css';

type Col = Omit<RowColumn, 'required'> & { required?: boolean };

export function ColumnsEditor({ columns, onChange }: { columns: readonly Col[]; onChange: (next: Col[]) => void }) {
  const set = (i: number, c: Col) => onChange(columns.map((x, k) => (k === i ? c : x)));
  const setType = (i: number, c: Col, type: Col['type']) => {
    const next: Col = { ...c, type };
    if (type === 'select' || type === 'radio') next.options = c.options ?? [{ value: 'option_1', label: '선택지 1' }];
    else delete next.options;
    if (type !== 'text') delete next.maxLength;
    set(i, next);
  };
  return (
    <div className={styles.stack}>
      <span className={styles.hint}>표의 칸</span>
      {columns.map((c, i) => (
        <div key={i} className={styles.subBox}>
          <div className={styles.grid}>
            <TextField label="key" value={c.key} onChange={(e) => set(i, { ...c, key: e.target.value })} />
            <TextField label="이름" value={c.label} onChange={(e) => set(i, { ...c, label: e.target.value })} />
            <Select
              label="종류"
              value={c.type}
              onValueChange={(v) => v && setType(i, c, v as Col['type'])}
              options={ROW_COLUMN_TYPES.map((t) => ({ value: t, label: FIELD_TYPE_LABEL[t] }))}
            />
            {c.type === 'text' ? (
              <TextField
                label="최대 글자 수"
                type="number"
                value={c.maxLength ?? ''}
                onChange={(e) => {
                  const next: Col = { ...c };
                  if (e.target.value) next.maxLength = Number(e.target.value);
                  else delete next.maxLength;
                  set(i, next);
                }}
              />
            ) : null}
          </div>
          <Checkbox label="필수" checked={c.required ?? false} onCheckedChange={(v) => set(i, { ...c, required: v })} />
          {c.options ? <OptionsEditor options={c.options} onChange={(o) => set(i, { ...c, options: o })} /> : null}
          <div className={styles.row}>
            <Button variant="ghost" onClick={() => onChange(move(columns, i, -1))}>
              ↑
            </Button>
            <Button variant="ghost" onClick={() => onChange(move(columns, i, 1))}>
              ↓
            </Button>
            <Button
              variant="ghost"
              disabled={columns.length <= 1}
              onClick={() => onChange(columns.filter((_, k) => k !== i))}
            >
              칸 빼기
            </Button>
          </div>
        </div>
      ))}
      <div>
        <Button
          variant="secondary"
          onClick={() => onChange([...columns, { key: `col_${columns.length + 1}`, type: 'text', label: '새 칸' }])}
        >
          칸 추가
        </Button>
      </div>
    </div>
  );
}
