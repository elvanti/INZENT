import { forwardRef, type HTMLAttributes } from 'react';
import { TONE_ICON, type Tone } from '../../atoms/icons';
import styles from './Notice.module.css';

export interface NoticeProps extends HTMLAttributes<HTMLDivElement> {
  tone?: Tone;
  /** 기본 note. 오류성 안내는 호출자가 alert/status로 바꾼다. */
  role?: 'note' | 'status' | 'alert';
}

export const Notice = forwardRef<HTMLDivElement, NoticeProps>(function Notice(
  { tone = 'info', role = 'note', children, className, ...rest },
  ref,
) {
  const Icon = TONE_ICON[tone];
  return (
    <div
      ref={ref}
      role={role}
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-tone={tone}
      {...rest}
    >
      <Icon className={styles.icon} />
      <div className={styles.body}>{children}</div>
    </div>
  );
});
