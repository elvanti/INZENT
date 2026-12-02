import * as React from 'react';
import { CalendarIcon } from 'lucide-react';
import { ko } from 'react-day-picker/locale';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './popover';
import { Calendar } from './calendar';
import { Input } from './input';
import { cn } from './utils';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' -> 로컬 자정 Date. 형식·달력상 유효하지 않으면 undefined. */
export function parseIsoDate(v: string): Date | undefined {
  const m = ISO.exec(v);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : undefined;
}

export function formatIsoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type DatePickerProps = {
  /** 'YYYY-MM-DD' 또는 ''(비어 있음) */
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
};

/** Popover+Calendar(ko). 달력은 입력칸 바로 아래에 열린다. 직접 입력은 유효한 'YYYY-MM-DD'가 될 때만 onChange 한다. */
export function DatePicker({
  value,
  onChange,
  placeholder = 'YYYY-MM-DD',
  className,
  disabled,
  ...rest
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState(value);
  React.useEffect(() => setText(value), [value]);
  const selected = parseIsoDate(value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className={cn('relative', className)}>
          <Input
            id={rest.id}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={rest['aria-label']}
            aria-invalid={rest['aria-invalid']}
            className="pr-10"
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value === '') onChange('');
              else if (parseIsoDate(e.target.value)) onChange(e.target.value);
            }}
            onBlur={() => setText(value)}
          />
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
          selected={selected}
          defaultMonth={selected}
          disabled={disabled}
          onSelect={(d) => {
            // 열린 채로 비활성이 되면 고르지 못하게(달력도 막고 여기서도 거른다)
            if (d && !disabled) {
              onChange(formatIsoDate(d));
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
