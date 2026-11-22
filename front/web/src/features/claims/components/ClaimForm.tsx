import { useMemo, useState, type ReactNode } from 'react';
import { buildRenderModel, type ClaimTemplate, type RenderField } from '@bozone/shared';
import { Badge, Checkbox, Field, RadioGroup, Select, SensitiveField, TextField, Textarea } from '@bozone/ui';
import { setFieldValue, type Values } from '../model/formState';
import styles from './ClaimForm.module.css';

const INPUT_TYPE: Partial<Record<string, string>> = { number: 'number', date: 'date', time: 'time', phone: 'tel' };

function FieldInput({ rf, error, onChange }: { rf: RenderField; error: ReactNode; onChange: (raw: unknown) => void }) {
  const { field, value } = rf;
  const sensitive = field.sensitive === true;
  const common = {
    label: field.label,
    required: rf.required,
    help: field.helpText,
    error,
    badge: sensitive ? <Badge tone="warning">민감 · 저장 안 됨</Badge> : undefined,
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
          {error ? <p className={styles.error}>{error}</p> : null}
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
              className={styles.choices}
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
    case 'boolean':
      return (
        <Field {...common} labelAs="span">
          {(ctrl) => (
            <div role="group" aria-labelledby={`${ctrl.id}-label`} aria-describedby={ctrl['aria-describedby']}>
              <Checkbox
                label="예"
                invalid={Boolean(error)}
                checked={value === true}
                onCheckedChange={(c) => onChange(c ? true : undefined)}
              />
            </div>
          )}
        </Field>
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

/**
 * 템플릿 엔진(buildRenderModel)으로 그린 청구 항목 편집기. 컨텍스트(사고 유형·미성년)는 청구 고정 칸에서 받는다.
 * 민감 항목(sensitive)은 암호화 입력 경로가 준비될 때까지 비활성 안내만 보이고 값에 넣지 않는다.
 */
export function ClaimFields({
  template,
  values,
  onValues,
  context,
  showAll,
}: {
  template: ClaimTemplate;
  values: Values;
  onValues: (v: Values) => void;
  context: Record<string, string | boolean>;
  showAll: boolean;
}) {
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const model = useMemo(() => buildRenderModel(template, values, { context }), [template, values, context]);
  const change = (rf: RenderField, raw: unknown) => {
    onValues(setFieldValue(values, rf.field, raw));
    setTouched((t) => new Set(t).add(rf.field.key));
  };
  return (
    <>
      {model.sections.map((s) => (
        <section key={s.key} className={styles.section} aria-label={s.label}>
          <h2 className={styles.sectionTitle}>{s.label}</h2>
          {s.description && <p className={styles.help}>{s.description}</p>}
          {s.fields.map((rf) => {
            if (rf.field.sensitive)
              return (
                <div key={rf.field.key} data-testid={`field-${rf.field.key}`}>
                  <Field
                    label={rf.field.label}
                    labelAs="span"
                    badge={<Badge tone="warning">민감 · 암호화 입력 준비 중</Badge>}
                  >
                    {() => (
                      <p className={styles.help}>
                        이 항목은 암호화 입력이 준비되면 채울 수 있습니다. 지금은 저장되지 않습니다.
                      </p>
                    )}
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

/** 비민감 항목 문제 수(민감 항목은 아직 입력할 수 없으므로 세지 않는다) */
export function countIssues(
  template: ClaimTemplate,
  values: Values,
  context: Record<string, string | boolean>,
): number {
  const m = buildRenderModel(template, values, { context });
  return m.sections.flatMap((s) => s.fields).filter((f) => !f.field.sensitive && f.issues.length > 0).length;
}

/** 저장할 값: 민감 항목 제거 */
export function nonSensitiveValues(template: ClaimTemplate, values: Values): Values {
  const sensitive = new Set(template.fields.filter((f) => f.sensitive).map((f) => f.key));
  return Object.fromEntries(Object.entries(values).filter(([k]) => !sensitive.has(k)));
}
