import { forwardRef, useState } from 'react';
import { EyeIcon, EyeOffIcon } from '../../atoms/icons';
import { Field } from '../field';
import type { TextFieldProps } from '../text-field';
import control from '../../styles/control.module.css';
import focus from '../../styles/focus.module.css';
import styles from './PasswordField.module.css';

export type PasswordFieldProps = Omit<TextFieldProps, 'type'>;

/**
 * 비밀번호 칸 + 보기 전환(시안 atoms/text-input 의 눈 아이콘). 가린 동안은 빗금 친 눈, 보이는 동안은 눈.
 * 전환 버튼 이름은 칸 라벨과 겹치지 않게 "입력한 비밀번호 보기"로 두고 눌림 상태(aria-pressed)로 알린다.
 */
export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(function PasswordField(
  {
    label,
    required,
    help,
    error,
    invalid,
    badge,
    hideLabel,
    fieldClassName,
    size = 'md',
    autoComplete = 'current-password',
    className,
    ...rest
  },
  ref,
) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      label={label}
      required={required}
      help={help}
      error={error}
      invalid={invalid}
      badge={badge}
      hideLabel={hideLabel}
      className={fieldClassName}
      controlId={rest.id}
    >
      {(ctrl) => (
        <div className={styles.wrap}>
          <input
            ref={ref}
            {...ctrl}
            {...rest}
            type={shown ? 'text' : 'password'}
            required={required}
            autoComplete={autoComplete}
            autoCapitalize="off"
            spellCheck={false}
            className={[control.control, styles.input, className].filter(Boolean).join(' ')}
            data-size={size}
            data-invalid={error || invalid ? '' : undefined}
            data-disabled={rest.disabled ? '' : undefined}
          />
          <button
            type="button"
            className={[styles.toggle, focus.ring].join(' ')}
            aria-label="입력한 비밀번호 보기"
            aria-pressed={shown}
            aria-controls={ctrl.id}
            disabled={rest.disabled}
            onClick={() => setShown((v) => !v)}
          >
            {shown ? <EyeIcon /> : <EyeOffIcon />}
          </button>
        </div>
      )}
    </Field>
  );
});
