import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildRenderModel, type ClaimTemplate, type Field as TemplateField, type RenderField } from '@bozone/shared';
import { Badge, Button, Checkbox, Field, RadioGroup, Select, SensitiveField, TextField, Textarea } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { setFieldValue, type Values } from '../model/formState';
import styles from './ClaimForm.module.css';

/** 사고정보 입력 방식 항목. 이 항목이 있는 구역은 기본 접힘(첨부서류로 대체)이고 '직접입력'을 눌러야 펼친다(2026-11-26 사용자 지시) */
const DETAIL_MODE = 'accident_detail_mode';

const INPUT_TYPE: Partial<Record<string, string>> = { number: 'number', date: 'date', time: 'time', phone: 'tel' };

function FieldInput({ rf, error, onChange }: { rf: RenderField; error: ReactNode; onChange: (raw: unknown) => void }) {
  const { field, value } = rf;
  const sensitive = field.sensitive === true;
  const common = {
    label: field.label,
    required: rf.required,
    help: field.helpText,
    error,
    badge: sensitive ? <Badge tone="warning">민감 · 이 기기에서 암호화</Badge> : undefined,
  };
  const str = (value as string | undefined) ?? '';
  switch (field.type) {
    case 'textarea':
      return sensitive ? (
        <SensitiveField kind="textarea" {...common} value={str} onChange={onChange} />
      ) : (
        <Textarea {...common} value={str} onChange={(e) => onChange(e.target.value)} />
      );
    case 'rrn':
      return <SensitiveField kind="rrn" {...common} value={str.replace(/\D/g, '')} onChange={onChange} />;
    case 'select':
      return <Select {...common} options={rf.options} value={str} onValueChange={onChange} />;
    case 'radio':
      return (
        <div className={styles.group}>
          <RadioGroup
            legend={
              <>
                {field.label}
                {rf.required && ' (필수)'}
              </>
            }
            value={value as string | undefined}
            onValueChange={onChange}
            options={rf.options}
            invalid={Boolean(error)}
          />
          {error ? <p className={page.error}>{error}</p> : null}
        </div>
      );
    case 'multi_select': {
      const cur = Array.isArray(value) ? (value as string[]) : [];
      return (
        <Field {...common} labelAs="span">
          {(ctrl) => (
            <div
              role="group"
              aria-labelledby={`${ctrl.id}-label`}
              aria-describedby={ctrl['aria-describedby']}
              // 선택지가 많으면(치아번호 등) 격자: 영구치 32개는 8칸(치식 사분면 한 줄), 유치 20개는 10칸
              className={rf.options.length > 12 ? styles.choicesGrid : styles.choices}
              style={
                rf.options.length > 12
                  ? { gridTemplateColumns: `repeat(${rf.options.length % 10 === 0 ? 10 : 8}, minmax(0, 1fr))` }
                  : undefined
              }
            >
              {rf.options.map((o) => (
                <Checkbox
                  key={o.value}
                  label={o.label}
                  invalid={Boolean(error)}
                  checked={cur.includes(o.value)}
                  onCheckedChange={(c) => onChange(c ? [...cur, o.value] : cur.filter((v) => v !== o.value))}
                />
              ))}
            </div>
          )}
        </Field>
      );
    }
    case 'rows':
      return <RowsInput rf={rf} error={error} onChange={onChange} />;
    case 'boolean':
      // 예/아니오 둘 다 고를 수 있어야 한다: 체크박스 하나면 필수 항목에 "아니오"로 답할 길이 없다(원본 양식도 □예 □아니오)
      return (
        <div className={styles.group}>
          <RadioGroup
            legend={
              <>
                {field.label}
                {rf.required && ' (필수)'}
              </>
            }
            value={value === true ? 'yes' : value === false ? 'no' : undefined}
            onValueChange={(v) => onChange(v === 'yes')}
            options={[
              { value: 'yes', label: '예' },
              { value: 'no', label: '아니오' },
            ]}
            invalid={Boolean(error)}
          />
          {error ? <p className={page.error}>{error}</p> : null}
        </div>
      );
    default:
      return sensitive ? (
        <SensitiveField
          kind="text"
          {...common}
          value={String(value ?? '')}
          onChange={onChange}
          placeholder={field.placeholder}
        />
      ) : (
        <TextField
          {...common}
          type={INPUT_TYPE[field.type] ?? 'text'}
          placeholder={field.placeholder}
          value={(value as string | number | undefined) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

type Row = Record<string, unknown>;

/** 반복 행(rows): 행마다 칸을 단순 입력으로 그리고 행 추가·삭제. 빈 칸은 행에서 뺀다(엔진 setFieldValue 와 같은 규칙) */
function RowsInput({ rf, error, onChange }: { rf: RenderField; error: ReactNode; onChange: (raw: unknown) => void }) {
  const { field } = rf;
  const rows = Array.isArray(rf.value) ? (rf.value as Row[]) : [];
  const max = field.maxRows ?? 1;
  const setCell = (i: number, key: string, raw: unknown) => {
    const row: Row = { ...rows[i] };
    if (raw === '' || raw === undefined || raw === null) delete row[key];
    else row[key] = raw;
    onChange(rows.map((r, j) => (j === i ? row : r)));
  };
  return (
    <div className={styles.group}>
      <p className={page.subtitle}>
        {field.label}
        {rf.required && ' (필수)'}
      </p>
      {rows.map((row, i) => (
        <fieldset key={i} className={styles.row} aria-label={`${field.label} ${i + 1}행`}>
          <legend className={styles.help}>{i + 1}행</legend>
          {(field.columns ?? []).map((c) => {
            const cell: TemplateField = { ...c, section: field.section, sensitive: false, deprecated: false };
            return (
              <FieldInput
                key={c.key}
                rf={{ field: cell, value: row[c.key], required: c.required, options: c.options ?? [], issues: [] }}
                error={undefined}
                onChange={(raw) => setCell(i, c.key, raw)}
              />
            );
          })}
          <Button variant="ghost" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            {i + 1}행 삭제
          </Button>
        </fieldset>
      ))}
      <Button variant="secondary" disabled={rows.length >= max} onClick={() => onChange([...rows, {}])}>
        행 추가{rows.length >= max ? `(최대 ${max}행)` : ''}
      </Button>
      {error ? <p className={page.error}>{error}</p> : null}
    </div>
  );
}

/**
 * 템플릿 엔진(buildRenderModel)으로 그린 청구 항목 편집기. 컨텍스트(사고 유형·미성년)는 청구 고정 칸에서 받는다.
 * 민감 항목(sensitive)은 가림 입력(SensitiveField)으로 받고, 저장할 때 이 기기에서 암호화한다(flows.saveClaim).
 * sensitiveLocked가 있으면(기존 민감 값을 아직 열지 않음) 민감 항목은 입력 대신 그 안내를 보인다.
 */
export function ClaimFields({
  template,
  values,
  onValues,
  context,
  showAll,
  sensitiveLocked,
}: {
  template: ClaimTemplate;
  values: Values;
  onValues: (v: Values | ((cur: Values) => Values)) => void;
  context: Record<string, string | boolean>;
  showAll: boolean;
  sensitiveLocked?: ReactNode;
}) {
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const model = useMemo(() => buildRenderModel(template, values, { context }), [template, values, context]);
  const hasMode = template.fields.some((f) => f.key === DETAIL_MODE);
  const direct = values[DETAIL_MODE] === 'direct';
  // 접힌 채로도 저장되게 비어 있으면 '첨부서류로 대체'로 채운다. 현재 값에 덧붙인다 — 렌더 때 값으로 덮어쓰면
  // 같은 때 부모가 불러온 청구 값을 지운다(개발 StrictMode 에서 수정 화면 값이 빈 채로 열리던 것, 2026-11-29)
  useEffect(() => {
    if (hasMode && values[DETAIL_MODE] === undefined)
      onValues((cur) => (cur[DETAIL_MODE] === undefined ? { ...cur, [DETAIL_MODE]: 'attached' } : cur));
  }, [hasMode, values, onValues]);
  const change = (rf: RenderField, raw: unknown) => {
    onValues(setFieldValue(values, rf.field, raw));
    setTouched((t) => new Set(t).add(rf.field.key));
  };
  return (
    <>
      {model.sections.map((s) => (
        <section key={s.key} className={styles.section} aria-label={s.label}>
          <h2 className={page.subtitle}>{s.label}</h2>
          {s.description && <p className={styles.help}>{s.description}</p>}
          {s.fields.some((rf) => rf.field.key === DETAIL_MODE) ? (
            <div data-testid={`field-${DETAIL_MODE}`}>
              <Button
                variant={direct ? 'primary' : 'secondary'}
                aria-pressed={direct}
                onClick={() => onValues({ ...values, [DETAIL_MODE]: direct ? 'attached' : 'direct' })}
              >
                직접입력
              </Button>
              {direct ? null : (
                <p className={styles.help}>사고 내용은 첨부서류로 대체합니다. 직접 적으려면 직접입력을 누르세요.</p>
              )}
            </div>
          ) : null}
          {s.fields.map((rf) => {
            if (rf.field.key === DETAIL_MODE) return null;
            if (s.fields.some((f) => f.field.key === DETAIL_MODE) && !direct) return null;
            if (rf.field.sensitive && sensitiveLocked)
              return (
                <div key={rf.field.key} data-testid={`field-${rf.field.key}`}>
                  <Field label={rf.field.label} labelAs="span" badge={<Badge tone="warning">민감 · 잠김</Badge>}>
                    {() => <p className={styles.help}>{sensitiveLocked}</p>}
                  </Field>
                </div>
              );
            const shown = showAll || touched.has(rf.field.key) ? rf.issues : [];
            return (
              <div key={rf.field.key} data-testid={`field-${rf.field.key}`}>
                <FieldInput
                  rf={rf}
                  error={shown.length ? shown.map((i) => i.message).join(' ') : undefined}
                  onChange={(raw) => change(rf, raw)}
                />
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

/** 항목 문제 수. 민감 항목은 열려 있을 때만 센다(잠겨 있으면 값이 화면에 없다) */
export function countIssues(
  template: ClaimTemplate,
  values: Values,
  context: Record<string, string | boolean>,
  opts: { sensitive?: boolean } = {},
): number {
  const m = buildRenderModel(template, values, { context });
  return m.sections
    .flatMap((s) => s.fields)
    .filter((f) => (opts.sensitive || !f.field.sensitive) && f.issues.length > 0).length;
}

/** 저장할 값: 민감 항목 제거 */
export function nonSensitiveValues(template: ClaimTemplate, values: Values): Values {
  const sensitive = new Set(template.fields.filter((f) => f.sensitive).map((f) => f.key));
  return Object.fromEntries(Object.entries(values).filter(([k]) => !sensitive.has(k)));
}
