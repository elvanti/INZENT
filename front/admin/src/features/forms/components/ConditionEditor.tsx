// 조건식(visible_when·required_when) 만들기. 묶음(그리고·또는·아님)은 안에 조건을 넣고, 단순 조건은 항목 + 값.
// 값 입력은 참조 항목의 종류를 따른다: 선택지가 있으면 고르기, 예/아니오면 참·거짓, 숫자면 숫자.
import { Button, Checkbox, Select, TextField } from '@bozone/ui';
import type { Condition } from '@bozone/shared';
import { changeCondKind, COND_LABEL, condKind, conditionKeys, type CondKind, type Tpl } from '../model/template-edit';
import { ListField } from './ListField';
import styles from './edit.module.css';

type Scalar = string | number | boolean;
const KINDS = Object.keys(COND_LABEL) as CondKind[];

/** 글자 입력 → 값. 청구 기본값(contextKeys)처럼 종류를 모르면 true·false 는 참·거짓으로 */
const parseScalar = (s: string, type: string | undefined): Scalar =>
  type === 'number' && s !== '' && Number.isFinite(Number(s))
    ? Number(s)
    : type === undefined && (s === 'true' || s === 'false')
      ? s === 'true'
      : s;

function ValueInput({
  tpl,
  field,
  value,
  onChange,
}: {
  tpl: Tpl;
  field: string;
  value: Scalar;
  onChange: (v: Scalar) => void;
}) {
  const f = tpl.fields.find((x) => x.key === field);
  if (f?.options)
    return (
      <Select
        label="값"
        value={String(value)}
        onValueChange={(v) => onChange(v)}
        options={f.options.map((o) => ({ value: o.value, label: o.label }))}
      />
    );
  if (f?.type === 'boolean' || typeof value === 'boolean')
    return (
      <Select
        label="값"
        value={String(value)}
        onValueChange={(v) => onChange(v === 'true')}
        options={[
          { value: 'true', label: '예(참)' },
          { value: 'false', label: '아니오(거짓)' },
        ]}
      />
    );
  return (
    <TextField
      label="값"
      type={f?.type === 'number' ? 'number' : 'text'}
      value={String(value)}
      onChange={(e) => onChange(parseScalar(e.target.value, f?.type))}
    />
  );
}

export function ConditionEditor({
  value,
  onChange,
  tpl,
  self,
  depth = 0,
}: {
  value: Condition;
  onChange: (next: Condition | undefined) => void;
  tpl: Tpl;
  /** 이 조건을 가진 항목(자기 참조 막기) */
  self?: string;
  depth?: number;
}) {
  const keys = conditionKeys(tpl, self);
  const kind = condKind(value);
  const first = keys[0]?.value ?? '';
  const firstValue = (field: string): Scalar => tpl.fields.find((f) => f.key === field)?.options?.[0]?.value ?? true;

  const head = (
    <div className={styles.row}>
      <Select
        label={depth ? '조건' : '이럴 때'}
        value={kind}
        onValueChange={(v) => v && onChange(changeCondKind(value, v as CondKind, first))}
        options={KINDS.map((k) => ({ value: k, label: COND_LABEL[k] }))}
      />
      <Button variant="ghost" onClick={() => onChange(undefined)}>
        {depth ? '빼기' : '조건 지우기'}
      </Button>
    </div>
  );

  if ('all' in value || 'any' in value) {
    const items = 'all' in value ? value.all : value.any;
    const wrap = (xs: Condition[]): Condition | undefined =>
      xs.length === 0 ? undefined : 'all' in value ? { all: xs } : { any: xs };
    return (
      <div className={styles.cond} data-depth={depth}>
        {head}
        {items.map((c, i) => (
          <ConditionEditor
            key={i}
            value={c}
            tpl={tpl}
            self={self}
            depth={depth + 1}
            onChange={(n) =>
              onChange(wrap(n ? items.map((x, k) => (k === i ? n : x)) : items.filter((_, k) => k !== i)))
            }
          />
        ))}
        <div>
          <Button
            variant="secondary"
            onClick={() => onChange(wrap([...items, { field: first, eq: firstValue(first) }]))}
          >
            조건 추가
          </Button>
        </div>
      </div>
    );
  }
  if ('not' in value)
    return (
      <div className={styles.cond} data-depth={depth}>
        {head}
        <ConditionEditor
          value={value.not}
          tpl={tpl}
          self={self}
          depth={depth + 1}
          onChange={(n) => onChange(n ? { not: n } : undefined)}
        />
      </div>
    );

  const field = value.field;
  const known = keys.some((k) => k.value === field);
  const setField = (f: string) => {
    if ('eq' in value) onChange({ field: f, eq: firstValue(f) });
    else if ('ne' in value) onChange({ field: f, ne: firstValue(f) });
    else if ('in' in value) onChange({ field: f, in: [firstValue(f)] });
    else if ('has' in value) onChange({ field: f, has: String(firstValue(f)) });
    else onChange({ ...value, field: f });
  };
  const target = tpl.fields.find((f) => f.key === field);
  return (
    <div className={styles.cond} data-depth={depth}>
      {head}
      <Select
        label="항목"
        value={field}
        onValueChange={(v) => v && setField(v)}
        options={known ? keys : [{ value: field, label: `${field} (없는 항목)` }, ...keys]}
      />
      {'eq' in value ? (
        <ValueInput tpl={tpl} field={field} value={value.eq} onChange={(v) => onChange({ field, eq: v })} />
      ) : null}
      {'ne' in value ? (
        <ValueInput tpl={tpl} field={field} value={value.ne} onChange={(v) => onChange({ field, ne: v })} />
      ) : null}
      {'filled' in value ? (
        <Select
          label="입력"
          value={String(value.filled)}
          onValueChange={(v) => onChange({ field, filled: v === 'true' })}
          options={[
            { value: 'true', label: '입력했을 때' },
            { value: 'false', label: '비어 있을 때' },
          ]}
        />
      ) : null}
      {'has' in value ? (
        target?.options ? (
          <Select
            label="포함 값"
            value={value.has}
            onValueChange={(v) => onChange({ field, has: v })}
            options={target.options.map((o) => ({ value: o.value, label: o.label }))}
          />
        ) : (
          <TextField label="포함 값" value={value.has} onChange={(e) => onChange({ field, has: e.target.value })} />
        )
      ) : null}
      {'in' in value ? (
        target?.options ? (
          <div className={styles.row}>
            {target.options.map((o) => (
              <Checkbox
                key={o.value}
                label={o.label}
                checked={value.in.includes(o.value)}
                onCheckedChange={(on) => {
                  const next = on ? [...value.in, o.value] : value.in.filter((x) => x !== o.value);
                  if (next.length) onChange({ field, in: next });
                }}
              />
            ))}
          </div>
        ) : (
          <ListField
            label="값들(쉼표로)"
            value={value.in}
            parse={(x) => parseScalar(x, target?.type)}
            onChange={(next) => next.length && onChange({ field, in: next })}
          />
        )
      ) : null}
    </div>
  );
}
