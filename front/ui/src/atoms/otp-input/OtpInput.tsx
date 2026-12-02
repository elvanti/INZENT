// 6자리 OTP 입력 6칸 자체 구현. input-otp 1.5.0이 런타임에 <style>을 주입해(CSP style-src 위반) 쓰지 않는다.
// 숫자만, 칸 자동 이동, 백스페이스 이전 칸, 붙여넣기 분배. 6자리가 차면 onComplete.
import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import styles from './OtpInput.module.css';

export const OTP_LENGTH = 6;

export interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  'aria-label'?: string;
}

const digits = (s: string) => s.replace(/\D/g, '').slice(0, OTP_LENGTH);

export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  'aria-label': label = '인증 코드',
}: OtpInputProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // 입력 처리 중 focus() 는 onFocus 를 바로 부르는데 그때 value 는 아직 이전 값이다 — 방금 보낸 값을 따로 들고 있는다
  const latest = useRef(value);
  latest.current = value;
  const focus = (i: number) => refs.current[Math.min(Math.max(i, 0), OTP_LENGTH - 1)]?.focus();

  const set = (next: string, focusAt: number, force = false) => {
    onChange(next);
    latest.current = next;
    if (next.length === OTP_LENGTH && (force || value.length < OTP_LENGTH)) onComplete?.(next);
    focus(focusAt);
  };
  const onPaste = (i: number, e: ClipboardEvent) => {
    e.preventDefault();
    const pasted = digits(e.clipboardData.getData('text'));
    if (!pasted) return;
    const next = digits(value.slice(0, i) + pasted);
    set(next, next.length, true);
  };
  const onKeyDown = (i: number, e: KeyboardEvent) => {
    if (e.key === 'Backspace' && !value[i] && i > 0) {
      e.preventDefault();
      set(value.slice(0, i - 1) + value.slice(i), i - 1);
    } else if (e.key === 'ArrowLeft') focus(i - 1);
    else if (e.key === 'ArrowRight') focus(i + 1);
  };

  return (
    <div role="group" aria-label={label} className={styles.row}>
      {Array.from({ length: OTP_LENGTH }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          // 첫 빈 칸 뒤 칸은 Tab 순서에서 뺀다 — 포커스를 첫 빈 칸으로 되돌리므로 Tab 으로 묶음을 빠져나가지 못하게 된다
          tabIndex={i > value.length ? -1 : undefined}
          disabled={disabled}
          aria-label={`${label} ${i + 1}번째 자리`}
          aria-invalid={invalid || undefined}
          data-invalid={invalid ? '' : undefined}
          className={styles.cell}
          value={value[i] ?? ''}
          onFocus={(e) => {
            // 값은 앞에서부터 이어진 숫자열이라 빈 칸을 건너뛴 칸에 쓰면 첫 빈 칸에 들어간다 — 포커스를 첫 빈 칸으로 옮긴다
            const len = latest.current.length;
            if (i > len) return refs.current[len]?.focus();
            e.currentTarget.select();
          }}
          onPaste={(e) => onPaste(i, e)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onChange={(e) => {
            const d = digits(e.target.value);
            if (!d) return set(value.slice(0, i) + value.slice(i + 1), i);
            const next = digits(value.slice(0, i) + d + value.slice(i + 1));
            set(next, i + d.length);
          }}
        />
      ))}
    </div>
  );
}
