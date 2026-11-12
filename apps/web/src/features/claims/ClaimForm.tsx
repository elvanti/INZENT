import { useMemo, useState } from 'react';
import { buildRenderModel, type RenderField } from '@bozone/shared';
import { TEMPLATES } from './templates';
import { parseContext, setFieldValue, type Values } from './formState';
import styles from './ClaimForm.module.css';

function FieldInput({ rf, onChange }: { rf: RenderField; onChange: (raw: unknown) => void }) {
  const { field, value } = rf;
  const id = `f-${field.key}`;
  const sensitive = field.sensitive === true;
  const [reveal, setReveal] = useState(false);
  switch (field.type) {
    case 'textarea':
      return (
        <>
          <textarea
            id={id}
            className={`${styles.input} ${sensitive && !reveal ? styles.masked : ''}`}
            autoComplete="off"
            value={(value as string) ?? ''}
            onChange={(e) => onChange(e.target.value)}
          />
          {sensitive && (
            <button type="button" className={styles.reveal} onClick={() => setReveal((r) => !r)}>
              {reveal ? '가리기' : '보기'}
            </button>
          )}
        </>
      );
    case 'select':
      return (
        <select
          id={id}
          className={styles.input}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">선택</option>
          {rf.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case 'radio':
      return (
        <div role="radiogroup" aria-labelledby={`${id}-label`} className={styles.choices}>
          {rf.options.map((o) => (
            <label key={o.value} className={styles.choice}>
              <input type="radio" name={field.key} checked={value === o.value} onChange={() => onChange(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
      );
    case 'multi_select': {
      const cur = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div className={styles.choices}>
          {rf.options.map((o) => (
            <label key={o.value} className={styles.choice}>
              <input
                type="checkbox"
                checked={cur.includes(o.value)}
                onChange={(e) => onChange(e.target.checked ? [...cur, o.value] : cur.filter((v) => v !== o.value))}
              />
              {o.label}
            </label>
          ))}
        </div>
      );
    }
    case 'boolean':
      return (
        <label className={styles.choice}>
          <input
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked ? true : undefined)}
          />
          예
        </label>
      );
    default: {
      // 민감 필드(rrn 포함)는 입력을 마스킹 표시한다.
      const type =
        sensitive || field.type === 'rrn'
          ? 'password'
          : field.type === 'number'
            ? 'number'
            : field.type === 'date'
              ? 'date'
              : field.type === 'time'
                ? 'time'
                : field.type === 'phone'
                  ? 'tel'
                  : 'text';
      return (
        <input
          id={id}
          className={styles.input}
          type={type}
          autoComplete="off"
          placeholder={field.placeholder}
          value={(value as string | number) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    }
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
      <p className={styles.notice} role="note">
        입력한 내용은 저장되지 않습니다. 이 화면을 벗어나거나 새로고침하면 사라집니다.
      </p>

      <label className={styles.label} htmlFor="template-select">
        청구서 종류
      </label>
      <select
        id="template-select"
        className={styles.input}
        value={templateId}
        onChange={(e) => {
          setTemplateId(e.target.value);
          setValues({});
          setCtx({});
          setTouched(new Set());
          setShowAll(false);
        }}
      >
        {TEMPLATES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.template.title}
          </option>
        ))}
      </select>
      <p className={styles.help}>
        {entry.id}, {entry.template.status}
      </p>

      {entry.template.contextKeys.length > 0 && (
        <section className={styles.context} aria-label="컨텍스트">
          <h2 className={styles.contextTitle}>컨텍스트 (개발용)</h2>
          <p className={styles.help}>청구 고정 컬럼 대체. true/false 입력 가능.</p>
          {entry.template.contextKeys.map((k) => (
            <div key={k} className={styles.field}>
              <label className={styles.label} htmlFor={`ctx-${k}`}>
                {k}
              </label>
              <input
                id={`ctx-${k}`}
                className={styles.input}
                value={ctx[k] ?? ''}
                onChange={(e) => setCtx((c) => ({ ...c, [k]: e.target.value }))}
              />
            </div>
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
              <div key={rf.field.key} className={styles.field} data-testid={`field-${rf.field.key}`}>
                <span id={`f-${rf.field.key}-label`} className={styles.labelRow}>
                  <label className={styles.label} htmlFor={`f-${rf.field.key}`}>
                    {rf.field.label}
                    {rf.required && <span className={styles.required}> (필수)</span>}
                  </label>
                  {rf.field.sensitive && <span className={styles.badge}>민감 · 저장 안 됨</span>}
                </span>
                <FieldInput rf={rf} onChange={(raw) => change(rf, raw)} />
                {rf.field.helpText && <p className={styles.help}>{rf.field.helpText}</p>}
                {shown.map((i) => (
                  <p key={i.code} className={styles.error} role="alert">
                    {i.message}
                  </p>
                ))}
              </div>
            );
          })}
        </section>
      ))}

      <button type="button" className={styles.button} onClick={() => setShowAll(true)}>
        입력 확인
      </button>
      {showAll && (
        <p className={model.ok ? styles.ok : styles.error} role="status">
          {model.ok
            ? '모든 항목이 유효합니다. (저장·전송은 되지 않습니다)'
            : `확인이 필요한 항목이 ${model.issues.length}개 있습니다.`}
        </p>
      )}
    </div>
  );
}
