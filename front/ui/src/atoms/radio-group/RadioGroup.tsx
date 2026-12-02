import * as RRadio from '@radix-ui/react-radio-group';
import { forwardRef, useId, type ReactNode } from 'react';
import styles from '../../styles/choice.module.css';

export interface RadioOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}
export interface RadioGroupProps {
  /** 필수: 그룹 이름(legend). 없으면 타입 오류. */
  legend: ReactNode;
  value: string | undefined;
  onValueChange: (value: string) => void;
  options: readonly RadioOption[];
  orientation?: 'vertical';
  invalid?: boolean;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export const RadioGroup = forwardRef<HTMLDivElement, RadioGroupProps>(function RadioGroup(
  { legend, value, onValueChange, options, invalid, disabled, name, className },
  ref,
) {
  const id = useId();
  return (
    <fieldset
      className={[styles.fieldset, className].filter(Boolean).join(' ')}
      data-invalid={invalid ? '' : undefined}
    >
      <legend id={`${id}-legend`} className={styles.legend}>
        {legend}
      </legend>
      <RRadio.Root
        ref={ref}
        className={styles.group}
        value={value ?? ''}
        onValueChange={onValueChange}
        disabled={disabled}
        name={name}
        orientation="vertical"
        aria-labelledby={`${id}-legend`}
        aria-invalid={invalid ? true : undefined}
      >
        {options.map((o) => (
          <label key={o.value} className={styles.row} data-disabled={o.disabled || disabled ? '' : undefined}>
            <RRadio.Item value={o.value} disabled={o.disabled} className={styles.box} data-shape="radio">
              <RRadio.Indicator className={styles.dot} />
            </RRadio.Item>
            <span className={styles.text}>{o.label}</span>
          </label>
        ))}
      </RRadio.Root>
    </fieldset>
  );
});
