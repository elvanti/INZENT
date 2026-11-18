import { useMemo, useState, type ReactNode } from 'react';
import { buildRenderModel, type RenderField } from '@bozone/shared';
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Notice,
  RadioGroup,
  Select,
  SensitiveField,
  TextField,
  Textarea,
} from '@bozone/ui';
import { TEMPLATES } from './templates';
import { parseContext, setFieldValue, type Values } from './formState';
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

export function ClaimForm() {
  const [templateId, setTemplateId] = useState(TEMPLATES[0]?.id ?? '');
  const [values, setValues] = useState<Values>({});
  const [ctx, setCtx] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());

  const entry = TEMPLATES.find((t) => t.id === templateId);
  const model = useMemo(
    () => (entry ? buildRenderModel(entry.template, values, { context: parseContext(ctx) }) : null),
    [entry, values, ctx],
  );

  if (!entry || !model) return <p>사용 가능한 템플릿이 없습니다.</p>;

  const change = (rf: RenderField, raw: unknown) => {
    setValues((v) => setFieldValue(v, rf.field, raw));
    setTouched((t) => new Set(t).add(rf.field.key));
  };

  return (
    <div className={styles.form}>
      <Notice>입력한 내용은 저장되지 않습니다. 이 화면을 벗어나거나 새로고침하면 사라집니다.</Notice>

      <Select
        label="청구서 종류"
        help={`${entry.id}, ${entry.template.status}`}
        options={TEMPLATES.map((t) => ({ value: t.id, label: t.template.title }))}
        value={templateId}
        onValueChange={(v) => {
          setTemplateId(v);
          setValues({});
          setCtx({});
          setTouched(new Set());
          setShowAll(false);
        }}
      />

      {entry.template.contextKeys.length > 0 && (
        <section className={styles.context} aria-label="컨텍스트">
          <h2 className={styles.contextTitle}>컨텍스트 (개발용)</h2>
          <p className={styles.help}>청구 고정 컬럼 대체. true/false 입력 가능.</p>
          {entry.template.contextKeys.map((k) => (
            <TextField
              key={k}
              label={k}
              value={ctx[k] ?? ''}
              onChange={(e) => setCtx((c) => ({ ...c, [k]: e.target.value }))}
            />
          ))}
        </section>
      )}

      {model.sections.map((s) => (
        <section key={s.key} className={styles.section} aria-label={s.label}>
          <h2 className={styles.sectionTitle}>{s.label}</h2>
          {s.description && <p className={styles.help}>{s.description}</p>}
          {s.fields.map((rf) => {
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

      <Button block onClick={() => setShowAll(true)}>
        입력 확인
      </Button>
      {showAll && (
        <Notice role="status" tone={model.ok ? 'success' : 'danger'}>
          {model.ok
            ? '모든 항목이 유효합니다. (저장·전송은 되지 않습니다)'
            : `확인이 필요한 항목이 ${model.issues.length}개 있습니다.`}
        </Notice>
      )}
    </div>
  );
}
