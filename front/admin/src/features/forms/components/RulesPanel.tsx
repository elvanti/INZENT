// 규정(청구 템플릿): 구역·입력 항목·당사자. 배치가 어떤 값을 어디에 찍는지 볼 때 같이 본다.
import type { TemplateSchema } from '../model/types';
import styles from './forms.module.css';

export function RulesPanel({ schema }: { schema: TemplateSchema }) {
  return (
    <div className={styles.rules}>
      <div>
        <h3>당사자</h3>
        <ul>
          {schema.parties.map((p) => (
            <li key={p.role}>
              {p.label}
              {p.required ? <span className={styles.required}>필수</span> : null}
              {p.signature ? <span className={styles.muted}> · 서명</span> : null}
            </li>
          ))}
        </ul>
      </div>
      {schema.sections.map((s) => (
        <div key={s.key}>
          <h3>{s.label}</h3>
          {s.description ? <p>{s.description}</p> : null}
          <ul>
            {schema.fields
              .filter((f) => f.section === s.key)
              .map((f) => (
                <li key={f.key}>
                  {f.label}
                  {f.required ? <span className={styles.required}>필수</span> : null}
                  <span className={styles.mono}> {f.key}</span>
                  {f.options ? (
                    <span className={styles.muted}> ({f.options.map((o) => o.label).join('·')})</span>
                  ) : null}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
