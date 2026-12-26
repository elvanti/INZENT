import * as RRadio from '@radix-ui/react-radio-group';
import { forwardRef, useId, type ReactNode } from 'react';
import styles from '../../styles/choice.module.css';

export interface RadioOption {
  value: string;
  label: ReactNode;
  /** 라벨 아래 설명(카드 모양에서 쓴다). 고르기의 이름이 아니라 설명으로 읽힌다 */
  description?: ReactNode;
  /** 카드 모양에서 왼쪽 그림(시안 08 청구 상세 서명 방식). 있으면 동그라미는 오른쪽 끝으로 간다 */
  icon?: ReactNode;
  disabled?: boolean;
}
export interface RadioGroupProps {
  /** 필수: 그룹 이름(legend). 없으면 타입 오류. */
  legend: ReactNode;
  /** 그룹 이름을 화면에서 숨긴다(같은 문구의 제목이 바로 위에 있을 때). 화면 읽기 프로그램은 그대로 읽는다 */
  hideLegend?: boolean;
  value: string | undefined;
  onValueChange: (value: string) => void;
  options: readonly RadioOption[];
  orientation?: 'vertical';
  /** card: 테두리 카드(시안 molecules/radio-field), 고르면 파란 테두리·연한 바탕 */
  variant?: 'list' | 'card';
  invalid?: boolean;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export const RadioGroup = forwardRef<HTMLDivElement, RadioGroupProps>(function RadioGroup(
  { legend, hideLegend, value, onValueChange, options, variant = 'list', invalid, disabled, name, className },
  ref,
) {
  const id = useId();
  return (
    <fieldset
      className={[styles.fieldset, className].filter(Boolean).join(' ')}
      data-invalid={invalid ? '' : undefined}
    >
      <legend id={`${id}-legend`} className={hideLegend ? styles.srOnly : styles.legend}>
        {legend}
      </legend>
      <RRadio.Root
        ref={ref}
        className={styles.group}
        data-variant={variant}
        value={value ?? ''}
        onValueChange={onValueChange}
        disabled={disabled}
        name={name}
        orientation="vertical"
        aria-labelledby={`${id}-legend`}
        aria-invalid={invalid ? true : undefined}
      >
        {options.map((o, i) => (
          <label
            key={o.value}
            className={styles.row}
            data-variant={variant}
            data-icon={o.icon ? '' : undefined}
            data-disabled={o.disabled || disabled ? '' : undefined}
          >
            {o.icon ? (
              <span className={styles.icon} aria-hidden="true">
                {o.icon}
              </span>
            ) : null}
            <RRadio.Item
              value={o.value}
              disabled={o.disabled}
              className={styles.box}
              data-shape="radio"
              aria-labelledby={o.description ? `${id}-${i}` : undefined}
              aria-describedby={o.description ? `${id}-${i}-d` : undefined}
            >
              <RRadio.Indicator className={styles.dot} />
            </RRadio.Item>
            <span className={styles.text}>
              {o.description ? (
                <>
                  <span id={`${id}-${i}`} className={styles.title}>
                    {o.label}
                  </span>
                  <span id={`${id}-${i}-d`} className={styles.help}>
                    {o.description}
                  </span>
                </>
              ) : (
                o.label
              )}
            </span>
          </label>
        ))}
      </RRadio.Root>
    </fieldset>
  );
});
