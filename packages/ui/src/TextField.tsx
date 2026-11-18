import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Field, type FieldBaseProps } from './Field';
import styles from './control.module.css';

type Size = 'md' | 'lg';
export type TextFieldProps = FieldBaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: Size; fieldClassName?: string };
export type TextareaProps = FieldBaseProps &
  TextareaHTMLAttributes<HTMLTextAreaElement> & { size?: Size; fieldClassName?: string };

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, required, help, error, badge, fieldClassName, size = 'md', autoComplete = 'off', className, ...rest },
  ref,
) {
  return (
    <Field label={label} required={required} help={help} error={error} badge={badge} className={fieldClassName}>
      {(ctrl) => (
        <input
          ref={ref}
          {...ctrl}
          {...rest}
          required={required}
          autoComplete={autoComplete}
          className={[styles.control, className].filter(Boolean).join(' ')}
          data-size={size}
          data-invalid={error ? '' : undefined}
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
    badge,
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
    <Field label={label} required={required} help={help} error={error} badge={badge} className={fieldClassName}>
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
          data-invalid={error ? '' : undefined}
          data-disabled={rest.disabled ? '' : undefined}
        />
      )}
    </Field>
  );
});
