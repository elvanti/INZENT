import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import focus from '../../styles/focus.module.css';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'tonal' | 'ghost' | 'danger';
/** sm은 admin 전용이라 이 타입에 없다(DESIGN_SPEC 4장 규칙 5). */
export type ButtonSize = 'md' | 'lg';

type Base = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  loading?: boolean;
};
/** 아이콘 단독 버튼은 aria-label이 필수(타입으로 강제). */
export type ButtonProps = Base &
  ({ children: ReactNode; icon?: ReactNode } | { children?: undefined; icon: ReactNode; 'aria-label': string });

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    block,
    loading,
    disabled,
    type = 'button',
    icon,
    children,
    className,
    onClick,
    ...rest
  },
  ref,
) {
  const off = disabled || loading;
  return (
    <button
      ref={ref}
      type={type}
      className={[styles.root, focus.ring, className].filter(Boolean).join(' ')}
      data-variant={variant}
      data-size={size}
      data-block={block ? '' : undefined}
      data-loading={loading ? '' : undefined}
      data-disabled={off ? '' : undefined}
      data-icon-only={children === undefined ? '' : undefined}
      disabled={off}
      aria-busy={loading ? true : undefined}
      onClick={off ? undefined : onClick}
      {...rest}
    >
      {loading ? (
        <span className={styles.spinner} aria-hidden />
      ) : icon ? (
        <span className={styles.icon}>{icon}</span>
      ) : null}
      {children}
    </button>
  );
});
