import type { ReactNode } from 'react';
import { BrandMark } from '../../atoms/brand-mark';
import styles from './AuthCard.module.css';

export type AuthCardProps = { title: string; children: ReactNode; footer?: ReactNode };

/** 로그인·가입·고객 서명 등 비로그인 화면의 공통 틀(가운데 카드, 360px 전폭) */
export function AuthCard({ title, children, footer }: AuthCardProps) {
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <p className={styles.brand}>
          <BrandMark />
          INZENT
        </p>
        <h1 className={styles.title}>{title}</h1>
        {children}
      </div>
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </main>
  );
}
