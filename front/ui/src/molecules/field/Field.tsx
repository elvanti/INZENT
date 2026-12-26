import { useId, type ReactNode } from 'react';
import { AlertIcon } from '../../atoms/icons';
import styles from './Field.module.css';

/** 컨트롤에 주입하는 접근성 속성(render prop). */
export interface FieldControlProps {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
  'aria-required': true | undefined;
}
export interface FieldBaseProps {
  label: ReactNode;
  required?: boolean;
  help?: ReactNode;
  error?: ReactNode;
  /** 문구 없이 틀린 칸으로만 표시(로그인 실패처럼 문구를 다른 칸 아래 한 번만 둘 때) */
  invalid?: boolean;
  badge?: ReactNode;
  /** 라벨을 화면에서 숨긴다(시안이 자리표시자만 둔 칸). 화면 읽기 프로그램은 그대로 읽는다 */
  hideLabel?: boolean;
  className?: string;
}
export interface FieldProps extends FieldBaseProps {
  children: (ctrl: FieldControlProps) => ReactNode;
  /** 라벨이 <label for>가 아니라 그룹 이름일 때(주민번호 2칸 등) */
  labelAs?: 'label' | 'span';
  labelId?: string;
  /** 호출자가 컨트롤 id 를 정했으면 그 id 로 라벨을 잇는다(생성 id 와 어긋나지 않게) */
  controlId?: string | undefined;
}

export function Field({
  label,
  required,
  help,
  error,
  invalid,
  badge,
  hideLabel,
  className,
  children,
  labelAs = 'label',
  labelId,
  controlId,
}: FieldProps) {
  const generated = useId();
  const id = controlId || generated;
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  const Label = labelAs;
  const bad = Boolean(error) || Boolean(invalid);
  return (
    <div className={[styles.root, className].filter(Boolean).join(' ')} data-invalid={bad ? '' : undefined}>
      <div className={[styles.labelRow, hideLabel ? styles.hidden : ''].filter(Boolean).join(' ')}>
        <Label className={styles.label} id={labelId ?? `${id}-label`} {...(labelAs === 'label' ? { htmlFor: id } : {})}>
          {label}
          {required ? <span className={styles.required}> (필수)</span> : null}
        </Label>
        {badge}
      </div>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': bad ? true : undefined,
        'aria-required': required ? true : undefined,
      })}
      {help ? (
        <p id={helpId} className={styles.help}>
          {help}
        </p>
      ) : null}
      {/* role="alert" 대신 polite 영역(입력마다 겹쳐 읽히지 않게) */}
      <div aria-live="polite" className={styles.errorSlot}>
        {error ? (
          <p id={errorId} className={styles.error}>
            <AlertIcon className={styles.errorIcon} />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
