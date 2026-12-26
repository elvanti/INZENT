import { ToggleGroup } from 'radix-ui';
import styles from './ToggleBadgeGroup.module.css';

export type ToggleBadgeOption<T extends string> = { value: T; label: string; disabled?: boolean };

/** 단일 선택 배지 그룹(청구의 보험 종류 등). 같은 항목을 다시 눌러도 선택은 해제되지 않는다. */
export function ToggleBadgeGroup<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
}: {
  value: T | null;
  onChange: (value: T) => void;
  options: ToggleBadgeOption<T>[];
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  /** Field 라벨(labelAs="span")로 이름을 붙일 때 */
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value ?? ''}
      onValueChange={(v) => {
        if (v) onChange(v as T);
      }}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      className={[styles.root, className].filter(Boolean).join(' ')}
    >
      {options.map((o) => (
        <ToggleGroup.Item key={o.value} value={o.value} disabled={o.disabled} className={styles.item}>
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
