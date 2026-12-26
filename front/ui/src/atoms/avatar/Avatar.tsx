import type { HTMLAttributes } from 'react';
import styles from './Avatar.module.css';

export interface AvatarProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** 이름. 첫 글자를 보여 준다 */
  name: string;
  /** lg: 고객 상세 머리처럼 크게 */
  size?: 'md' | 'lg';
}

/** 이름 첫 글자 동그라미. 이름은 옆에 글자로 따로 쓰므로 읽지 않는다 */
export function Avatar({ name, size = 'md', className, ...rest }: AvatarProps) {
  return (
    <span
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-size={size === 'lg' ? 'lg' : undefined}
      aria-hidden="true"
      {...rest}
    >
      {name.trim().slice(0, 1)}
    </span>
  );
}
