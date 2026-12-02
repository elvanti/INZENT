import { ToggleGroup, ToggleGroupItem } from '../../shadcn/toggle-group';
import { cn } from '../../shadcn/utils';

export type ToggleBadgeOption<T extends string> = { value: T; label: string; disabled?: boolean };

/** 단일 선택 배지 그룹(청구의 보험 종류 등). 같은 항목을 다시 눌러도 선택은 해제되지 않는다. */
export function ToggleBadgeGroup<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  value: T | null;
  onChange: (value: T) => void;
  options: ToggleBadgeOption<T>[];
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      value={value ?? ''}
      onValueChange={(v) => {
        if (v) onChange(v as T);
      }}
      disabled={disabled}
      spacing={2}
      aria-label={ariaLabel}
      className={cn('flex-wrap', className)}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          variant="outline"
          className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-8 rounded-full px-3 text-xs"
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
