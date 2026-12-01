import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import styles from './Badge.module.css';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';
export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { tone = 'neutral', icon, children, className, ...rest },
  ref,
) {
  return (
    <span ref={ref} className={[styles.root, className].filter(Boolean).join(' ')} data-tone={tone} {...rest}>
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      {children}
    </span>
  );
});
