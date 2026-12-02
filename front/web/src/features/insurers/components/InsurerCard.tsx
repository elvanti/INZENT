import { INSURER_CATEGORY_LABELS, safeUrl, telHref, type Insurer } from '@bozone/shared';
import { Button, StatusBadge } from '@bozone/ui';
import styles from './insurers.module.css';

/** 보험사 한 곳의 포털 링크·고객센터·청구 팩스(organism). */
export function InsurerCard({
  insurer: i,
  faxMode,
  onCopy,
}: {
  insurer: Insurer;
  faxMode: string | undefined;
  onCopy: (number: string) => void;
}) {
  return (
    <article className={styles.card}>
      <h3 className={styles.title}>
        {i.name}
        <StatusBadge>{INSURER_CATEGORY_LABELS[i.category]}</StatusBadge>
        {faxMode ? <StatusBadge tone="info">{faxMode}</StatusBadge> : null}
      </h3>
      <div className={styles.body}>
        <div className={styles.links}>
          {[...i.design, ...i.policy].map((l) => {
            const href = safeUrl(l.url);
            return href ? (
              <a key={l.url} href={href} target="_blank" rel="noopener noreferrer" className={styles.link}>
                {l.label}
              </a>
            ) : null;
          })}
        </div>
        {i.phones.map((p) => {
          const tel = telHref(p.number);
          return (
            <div key={p.label + p.number}>
              {p.label}:{' '}
              {tel ? (
                <a href={tel} className={styles.link}>
                  {p.number}
                </a>
              ) : (
                p.number
              )}
            </div>
          );
        })}
        {i.fax.map((f) => (
          <div key={f.label + f.number} className={styles.faxRow}>
            <span>
              팩스 {f.label}: {f.number}
            </span>
            <Button variant="secondary" aria-label={`${i.name} 팩스 번호 복사`} onClick={() => onCopy(f.number)}>
              복사
            </Button>
          </div>
        ))}
        {i.fax.length === 0 && i.faxNote ? <p className={styles.note}>{i.faxNote}</p> : null}
      </div>
    </article>
  );
}
