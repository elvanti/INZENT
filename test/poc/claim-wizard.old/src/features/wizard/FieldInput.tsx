// 렌더 모델의 필드 하나를 입력란으로 그린다. 템플릿의 모든 필드 타입을 다룬다.
import type { RenderField } from '@bozone/shared';
import { Check } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

interface FieldInputProps {
  rf: RenderField;
  onChange: (key: string, value: unknown) => void;
}

const INPUT =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none';

function ChoiceButton(props: {
  selected: boolean;
  role: 'radio' | 'checkbox';
  size: 'md' | 'sm';
  onClick: () => void;
  children: ReactNode;
}) {
  const size = props.size === 'md' ? 'gap-2 px-4 py-2 text-sm' : 'gap-1.5 px-3.5 py-2 text-xs';
  const tone = props.selected
    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50';
  return (
    <button
      type="button"
      role={props.role}
      aria-checked={props.selected}
      onClick={props.onClick}
      className={`inline-flex items-center rounded-xl border font-semibold transition ${size} ${tone}`}
    >
      {props.selected && <Check className="h-3.5 w-3.5" />}
      <span>{props.children}</span>
    </button>
  );
}

export function FieldInput({ rf, onChange }: FieldInputProps) {
  const { field, value, required, options, issues } = rf;
  const id = useId();
  const labelId = `${id}-label`;
  const errorId = `${id}-error`;
  const [touched, setTouched] = useState(false);

  const set = (next: unknown) => {
    setTouched(true);
    onChange(field.key, next);
  };
  const text = typeof value === 'string' ? value : '';
  // 아직 손대지 않은 빈 필수 항목까지 처음부터 빨갛게 보이지 않게 한다. 형식 오류는 바로 보여 준다.
  const issue = issues.find((i) => touched || i.code !== 'required');
  const common = {
    id,
    'aria-invalid': issue ? true : undefined,
    'aria-describedby': issue ? errorId : undefined,
    onBlur: () => setTouched(true),
  };

  const control = (): ReactNode => {
    switch (field.type) {
      case 'radio':
        return (
          <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
            {options.map((opt) => (
              <ChoiceButton
                key={opt.value}
                role="radio"
                size="md"
                selected={value === opt.value}
                onClick={() => set(opt.value)}
              >
                {opt.label}
              </ChoiceButton>
            ))}
          </div>
        );

      case 'multi_select': {
        const picked = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
        return (
          <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
            {options.map((opt) => {
              const selected = picked.includes(opt.value);
              return (
                <ChoiceButton
                  key={opt.value}
                  role="checkbox"
                  size="sm"
                  selected={selected}
                  onClick={() => set(selected ? picked.filter((v) => v !== opt.value) : [...picked, opt.value])}
                >
                  {opt.label}
                </ChoiceButton>
              );
            })}
          </div>
        );
      }

      case 'boolean':
        return (
          <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
            <ChoiceButton role="radio" size="md" selected={value === true} onClick={() => set(true)}>
              예
            </ChoiceButton>
            <ChoiceButton role="radio" size="md" selected={value === false} onClick={() => set(false)}>
              아니오
            </ChoiceButton>
          </div>
        );

      case 'select':
        return (
          <select {...common} value={text} onChange={(e) => set(e.target.value)} className={`${INPUT} py-2.5`}>
            <option value="">{field.placeholder ?? '선택'}</option>
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        );

      case 'textarea':
        return (
          <textarea
            {...common}
            rows={3}
            value={text}
            onChange={(e) => set(e.target.value)}
            placeholder={field.placeholder}
            className={`${INPUT} py-2.5`}
          />
        );

      case 'date':
      case 'time':
        return (
          <input
            {...common}
            type={field.type}
            value={text}
            onChange={(e) => set(e.target.value)}
            className={`${INPUT} sm:max-w-xs`}
          />
        );

      case 'number':
        return (
          <input
            {...common}
            type="number"
            inputMode="decimal"
            min={field.min}
            max={field.max}
            value={typeof value === 'number' ? value : ''}
            onChange={(e) => set(e.target.value === '' ? undefined : Number(e.target.value))}
            placeholder={field.placeholder}
            className={`${INPUT} sm:max-w-xs`}
          />
        );

      case 'phone':
      case 'rrn':
      case 'text':
        return (
          <input
            {...common}
            type={field.type === 'phone' ? 'tel' : 'text'}
            inputMode={field.type === 'rrn' ? 'numeric' : undefined}
            autoComplete="off"
            value={text}
            onChange={(e) => set(e.target.value)}
            placeholder={field.placeholder}
            className={INPUT}
          />
        );
    }
  };

  return (
    <div className="space-y-1.5">
      <label id={labelId} htmlFor={id} className="block text-xs font-bold text-slate-800">
        {field.label}
        {required && <span className="ml-1 text-rose-600">*</span>}
      </label>
      {control()}
      {field.helpText && <p className="text-[11px] text-slate-500">{field.helpText}</p>}
      {issue && (
        <p id={errorId} className="text-[11px] font-medium text-rose-600">
          {issue.message}
        </p>
      )}
    </div>
  );
}
