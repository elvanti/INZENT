// 민감 입력(가림·보기). 값은 항상 부모(controlled)가 들고, 이 컴포넌트는 저장·로깅·전송을 하지 않는다(D-024 경계).
// 기본 가림, "보기"를 누른 동안만 평문. 입력창이 포커스를 잃거나 10초가 지나면 다시 가린다.
// 값은 토스트·오류 문구·aria-label·title 어디에도 넣지 않는다.
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { Button } from '../../atoms/button';
import { Field, type FieldBaseProps } from '../field';
import control from '../../styles/control.module.css';
import styles from './SensitiveField.module.css';

export const REVEAL_MS = 10_000;

export interface SensitiveFieldProps extends FieldBaseProps {
  kind: 'text' | 'textarea' | 'rrn';
  value: string;
  onChange: (value: string) => void;
  revealLabel?: { show: string; hide: string };
  disabled?: boolean;
  placeholder?: string;
}

const digits = (s: string) => s.replace(/\D/g, '');

export function SensitiveField({
  kind,
  value,
  onChange,
  revealLabel = { show: '보기', hide: '가리기' },
  disabled,
  placeholder,
  ...field
}: SensitiveFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLInputElement>(null);
  const groupId = useId();
  const controlsId = `${groupId}-ctrl`;
  // 주민번호 앞·뒤 칸은 따로 들고 있다: 한 문자열을 6자리에서 자르면 앞자리가 6자리보다 짧을 때 뒤(가린) 숫자가 앞(보이는) 칸으로 넘어온다
  const [rrnParts, setRrnParts] = useState(() => ({ front: value.slice(0, 6), back: value.slice(6, 13) }));
  useEffect(() => {
    // 부모가 값을 바꿨을 때만(이 칸이 낸 값이 아니면) 다시 나눈다
    setRrnParts((p) => (p.front + p.back === value ? p : { front: value.slice(0, 6), back: value.slice(6, 13) }));
  }, [value]);

  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setRevealed(false), REVEAL_MS);
    return () => clearTimeout(t);
  }, [revealed]);

  // 포커스가 이 칸(입력·보기 버튼) 밖으로 나갈 때만 가린다. 버튼에서 밖으로 나가는 것도 포함(버튼에도 단다)
  const onBlur = useCallback((e: FocusEvent) => {
    if (e.relatedTarget instanceof Node && rootRef.current?.contains(e.relatedTarget)) return;
    setRevealed(false);
  }, []);

  const masked = !revealed;
  const toggle = (controls: string) => (
    <Button
      variant="ghost"
      block
      className={styles.toggle}
      aria-pressed={revealed}
      aria-controls={controls}
      disabled={disabled}
      onBlur={onBlur}
      onClick={() => setRevealed((r) => !r)}
    >
      {revealed ? revealLabel.hide : revealLabel.show}
    </Button>
  );
  const common = {
    autoComplete: 'off',
    spellCheck: false,
    autoCorrect: 'off',
    autoCapitalize: 'off',
    disabled,
    onBlur,
  } as const;

  if (kind === 'rrn') {
    const { front, back } = rrnParts;
    const emit = (f: string, b: string) => {
      setRrnParts({ front: f, back: b });
      onChange(f + b);
    };
    return (
      <Field {...field} labelAs="span" labelId={`${groupId}-label`}>
        {(ctrl) => (
          <div className={styles.rrn} ref={rootRef}>
            <div
              role="group"
              aria-labelledby={`${groupId}-label`}
              aria-describedby={ctrl['aria-describedby']}
              className={styles.rrnInputs}
              id={controlsId}
            >
              <input
                {...common}
                type="text"
                inputMode="numeric"
                maxLength={6}
                aria-label="주민등록번호 앞 6자리"
                aria-invalid={ctrl['aria-invalid']}
                aria-required={ctrl['aria-required']}
                className={control.control}
                data-invalid={field.error ? '' : undefined}
                value={front}
                onChange={(e) => {
                  const f = digits(e.target.value).slice(0, 6);
                  emit(f, back);
                  if (f.length === 6) backRef.current?.focus();
                }}
              />
              <span aria-hidden className={styles.dash}>
                -
              </span>
              <input
                {...common}
                ref={backRef}
                type={masked ? 'password' : 'text'}
                inputMode="numeric"
                maxLength={7}
                aria-label="주민등록번호 뒤 7자리"
                aria-invalid={ctrl['aria-invalid']}
                aria-required={ctrl['aria-required']}
                className={control.control}
                data-invalid={field.error ? '' : undefined}
                data-masked={masked ? 'true' : 'false'}
                value={back}
                onChange={(e) => emit(front, digits(e.target.value).slice(0, 7))}
              />
            </div>
            {toggle(controlsId)}
          </div>
        )}
      </Field>
    );
  }

  return (
    <Field {...field}>
      {(ctrl) => (
        <div className={styles.single} ref={rootRef}>
          {kind === 'textarea' ? (
            // textarea 가림은 CSS(-webkit-text-security) 의존이라 "가림 보조"다. 원문 입력이 필요한 화면은 MaskedText 미리보기를 쓴다.
            <textarea
              {...common}
              {...ctrl}
              rows={4}
              placeholder={placeholder}
              className={control.control}
              data-masked={masked ? 'true' : 'false'}
              data-invalid={field.error ? '' : undefined}
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
          ) : (
            <input
              {...common}
              {...ctrl}
              type={masked ? 'password' : 'text'}
              placeholder={placeholder}
              className={control.control}
              data-masked={masked ? 'true' : 'false'}
              data-invalid={field.error ? '' : undefined}
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
          )}
          {toggle(ctrl.id)}
        </div>
      )}
    </Field>
  );
}

/** 읽기 전용 표시. 마스킹 로직은 갖지 않는다(@bozone/shared의 mask 유틸 결과를 받아 보여 주기만). */
export function MaskedText({
  children,
  labelledBy,
  multiline,
  className,
  ...rest
}: HTMLAttributes<HTMLElement> & { children: ReactNode; labelledBy?: string; multiline?: boolean }) {
  const Tag = multiline ? 'pre' : 'span';
  return (
    <Tag
      {...rest}
      aria-labelledby={labelledBy}
      className={[styles.masked, className].filter(Boolean).join(' ')}
      data-multiline={multiline ? '' : undefined}
    >
      {children}
    </Tag>
  );
}
