import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Field, type FieldBaseProps } from '../field';
import styles from '../../styles/control.module.css';

type Size = 'md' | 'lg';
export type TextFieldProps = FieldBaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: Size; fieldClassName?: string };
export type TextareaProps = FieldBaseProps &
  TextareaHTMLAttributes<HTMLTextAreaElement> & { size?: Size; fieldClassName?: string };

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  {
    label,
    required,
    help,
    error,
    invalid,
    badge,
    hideLabel,
    fieldClassName,
    size = 'md',
    autoComplete = 'off',
    className,
    ...rest
  },
  ref,
) {
  return (
    <Field
      label={label}
      required={required}
      help={help}
      error={error}
      invalid={invalid}
      badge={badge}
      hideLabel={hideLabel}
      className={fieldClassName}
      controlId={rest.id}
    >
      {(ctrl) => (
        <input
          ref={ref}
          {...ctrl}
          {...rest}
          // 크롬 날짜 칸은 max 가 없으면 연도를 6자리까지 받아 "20261124"를 이어 치면 202611-…이 된다
          max={rest.max ?? (rest.type === 'date' ? '9999-12-31' : undefined)}
          required={required}
          autoComplete={autoComplete}
          className={[styles.control, className].filter(Boolean).join(' ')}
          data-size={size}
          data-invalid={error || invalid ? '' : undefined}
          data-disabled={rest.disabled ? '' : undefined}
        />
      )}
    </Field>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    label,
    required,
    help,
    error,
    invalid,
    badge,
    hideLabel,
    fieldClassName,
    size = 'md',
    autoComplete = 'off',
    rows = 4,
    className,
    ...rest
  },
  ref,
) {
  return (
    <Field
      label={label}
      required={required}
      help={help}
      error={error}
      invalid={invalid}
      badge={badge}
      hideLabel={hideLabel}
      className={fieldClassName}
      controlId={rest.id}
    >
      {(ctrl) => (
        <textarea
          ref={ref}
          {...ctrl}
          {...rest}
          rows={rows}
          required={required}
          autoComplete={autoComplete}
          className={[styles.control, className].filter(Boolean).join(' ')}
          data-size={size}
          data-invalid={error || invalid ? '' : undefined}
          data-disabled={rest.disabled ? '' : undefined}
        />
      )}
    </Field>
  );
});
