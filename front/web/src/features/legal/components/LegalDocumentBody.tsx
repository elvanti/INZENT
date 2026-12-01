import { Notice } from '@bozone/ui';
import { bodyBlocks, SECURITY_LIMITS } from '../model';
import styles from './legal.module.css';

/** 약관 본문(평문 → 제목·문단). HTML로 해석하지 않는다 */
export function LegalDocumentBody({ body, headingLevel = 2 }: { body: string; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className={styles.doc}>
      {bodyBlocks(body).map((b, i) => (b.kind === 'heading' ? <H key={i}>{b.text}</H> : <p key={i}>{b.text}</p>))}
    </div>
  );
}

/** 대외 표기 필수 안내 2가지(키 분실 시 복구 불가·웹 코드 공급망 한계) */
export function SecurityLimitsNotice() {
  return (
    <Notice tone="warning">
      <strong>꼭 알아 두세요</strong>
      <ul className={styles.limits}>
        {SECURITY_LIMITS.map((l) => (
          <li key={l.title}>
            <strong>{l.title}</strong>: {l.text}
          </li>
        ))}
      </ul>
    </Notice>
  );
}
