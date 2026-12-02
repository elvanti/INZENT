import { forwardRef, type SelectHTMLAttributes } from 'react';
import { Field, type FieldBaseProps } from '../field';
import { ChevronDownIcon } from '../../atoms/icons';
import control from '../../styles/control.module.css';
import styles from './Select.module.css';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}
/** 1차는 네이티브 select(DESIGN_SPEC 5-2, Q7). onValueChange는 값 문자열로 부른다. */
export type SelectProps = FieldBaseProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
    options: readonly SelectOption[];
    placeholder?: string;
    onValueChange?: (value: string) => void;
    fieldClassName?: string;
  };

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    label,
    required,
    help,
    error,
    badge,
    fieldClassName,
    options,
    placeholder = '선택',
    onValueChange,
    onChange,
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
      badge={badge}
      className={fieldClassName}
      controlId={rest.id}
    >
      {(ctrl) => (
        <div className={styles.wrap}>
          <select
            ref={ref}
            {...ctrl}
            {...rest}
            required={required}
            className={[control.control, styles.select, className].filter(Boolean).join(' ')}
            data-invalid={error ? '' : undefined}
            onChange={(e) => {
              onChange?.(e);
              onValueChange?.(e.target.value);
            }}
          >
            <option value="">{placeholder}</option>
            {options.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className={styles.chevron} />
        </div>
      )}
    </Field>
  );
});
