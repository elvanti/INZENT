import * as RCheckbox from '@radix-ui/react-checkbox';
import { forwardRef, useId, type ReactNode } from 'react';
import { CheckIcon, MinusIcon } from '../icons';
import styles from '../../styles/choice.module.css';

export interface CheckboxProps {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  /** 표 칸처럼 글자를 보이지 않게 둘 때(화면 읽기 프로그램에는 이름으로 남는다) */
  labelHidden?: boolean;
  help?: ReactNode;
  disabled?: boolean;
  invalid?: boolean;
  name?: string;
  className?: string;
}

/** 행 전체가 <label>(클릭 영역 44px), 박스 모양+아이콘으로 상태 구분(색 단독 아님). */
export const Checkbox = forwardRef<HTMLButtonElement, CheckboxProps>(function Checkbox(
  { checked, onCheckedChange, label, labelHidden, help, disabled, invalid, name, className },
  ref,
) {
  const id = useId();
  return (
    <label className={[styles.row, className].filter(Boolean).join(' ')} data-disabled={disabled ? '' : undefined}>
      <RCheckbox.Root
        ref={ref}
        id={id}
        name={name}
        className={styles.box}
        checked={checked}
        disabled={disabled}
        data-invalid={invalid ? '' : undefined}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={help ? `${id}-help` : undefined}
        onCheckedChange={(v) => onCheckedChange(v === true)}
      >
        <RCheckbox.Indicator className={styles.indicator}>
          {checked === 'indeterminate' ? <MinusIcon /> : <CheckIcon />}
        </RCheckbox.Indicator>
      </RCheckbox.Root>
      <span className={labelHidden ? styles.srOnly : styles.text}>
        <span>{label}</span>
        {help ? (
          <span id={`${id}-help`} className={styles.help}>
            {help}
          </span>
        ) : null}
      </span>
    </label>
  );
});
