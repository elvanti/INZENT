import * as React from 'react';
import { CalendarIcon, XIcon } from 'lucide-react';
import { ko } from 'react-day-picker/locale';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '../../shadcn/popover';
import { Calendar } from '../../shadcn/calendar';
import { Input } from '../../shadcn/input';
import { cn } from '../../shadcn/utils';
import { formatIsoDate, parseIsoDate } from '../../shadcn/date-picker';

/** 숫자만 남겨 YYYY-MM-DD 로 하이픈을 넣는다(붙여넣기 '1990.07.04'·'19900704' 포함). */
export function maskDate(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

export type DatePickerProps = {
  /** 'YYYY-MM-DD' 또는 null/''(비어 있음) */
  value: string | null;
  onChange: (value: string | null) => void;
  /** 'YYYY-MM-DD'. 범위 밖 날짜는 선택·입력 반영하지 않는다. */
  min?: string;
  max?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  /** true면 값이 있을 때 지우기 버튼을 보인다 */
  clearable?: boolean;
  onBlur?: () => void;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
};

export function DatePicker({
  value,
  onChange,
  min,
  max,
  placeholder = 'YYYY-MM-DD',
  className,
  disabled,
  clearable = true,
  onBlur,
  ...rest
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const current = value ?? '';
  const [text, setText] = React.useState(current);
  React.useEffect(() => setText(current), [current]);
  const selected = parseIsoDate(current);
  const minDate = min ? parseIsoDate(min) : undefined;
  const maxDate = max ? parseIsoDate(max) : undefined;
  const inRange = (d: Date) => (!minDate || d >= minDate) && (!maxDate || d <= maxDate);
  const thisYear = new Date().getFullYear();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className={cn('relative', className)}>
          <Input
            id={rest.id}
            name={rest.name}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={rest['aria-label']}
            aria-invalid={rest['aria-invalid']}
            className={clearable && current ? 'pr-16' : 'pr-10'}
            onChange={(e) => {
              const next = maskDate(e.target.value);
              setText(next);
              if (next === '') onChange(null);
              else {
                const d = parseIsoDate(next);
                if (d && inRange(d)) onChange(next);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && !open) {
                e.preventDefault();
                setOpen(true);
              }
            }}
            onBlur={() => {
              setText(current);
              onBlur?.();
            }}
          />
          {clearable && current && !disabled ? (
            <button
              type="button"
              aria-label="날짜 지우기"
              className="text-muted-foreground absolute inset-y-0 right-8 flex w-8 items-center justify-center"
              onClick={() => onChange(null)}
            >
              <XIcon className="size-4" />
            </button>
          ) : null}
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label="달력 열기"
              className="text-muted-foreground absolute inset-y-0 right-0 flex w-10 items-center justify-center disabled:opacity-50"
            >
              <CalendarIcon className="size-4" />
            </button>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" side="bottom" className="w-auto p-0">
        <Calendar
          mode="single"
          locale={ko}
          captionLayout="dropdown"
          startMonth={minDate ?? new Date(1900, 0)}
          endMonth={maxDate ?? new Date(thisYear + 10, 11)}
          disabled={[...(minDate ? [{ before: minDate }] : []), ...(maxDate ? [{ after: maxDate }] : [])]}
          formatters={{ formatMonthDropdown: (d) => `${d.getMonth() + 1}월` }}
          selected={selected}
          defaultMonth={selected ?? (maxDate && maxDate < new Date() ? maxDate : undefined)}
          onSelect={(d) => {
            if (d) {
              onChange(formatIsoDate(d));
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export { formatIsoDate, parseIsoDate };
