import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import styles from './Badge.module.css';

/**
 * brand: 진한 파랑 바탕 + 흰 글자(시안 08 '결과 도착'처럼 가장 먼저 볼 상태).
 * warning-muted·danger-muted: 조금 짙은 주황·빨강 바탕(시안 08 청구 목록의 비대면 서명 대기·실패)
 */
export type BadgeTone =
  'neutral' | 'info' | 'success' | 'warning' | 'warning-muted' | 'danger' | 'danger-muted' | 'brand' | 'brand-subtle';
/** sm: 작은 글자(기본). md: 표 안 상태처럼 본문 크기 글자, 높이 24. lg: 시안 08 표 상태, 높이 32·굵은 글자 */
export type BadgeSize = 'sm' | 'md' | 'lg';
export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
  icon?: ReactNode;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { tone = 'neutral', size = 'sm', icon, children, className, ...rest },
  ref,
) {
  return (
    <span
      ref={ref}
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-tone={tone}
      data-size={size === 'sm' ? undefined : size}
      {...rest}
    >
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      {children}
    </span>
  );
});
