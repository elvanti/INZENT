// 주민등록번호 13자리 입력(앞6-뒤7). 로직 없음: 유효성·체크섬은 부모가 주는 analyze(@bozone/shared analyzeRrn 기반)가 판단한다.
// 뒤 7자리는 기본 가림, 보기 토글, 포커스가 입력·토글 밖으로 나가면 다시 가린다. 값은 로그·aria에 넣지 않는다.
import { useRef, useState, type FocusEvent } from 'react';
import { Button } from '../Button';
import { Field, type FieldBaseProps } from '../Field';
import styles from './RrnInput.module.css';

export interface RrnValue {
  front6: string;
  back7: string;
  valid: boolean;
}
export interface RrnAnalysisResult {
  valid: boolean;
  /** 체크섬 불일치 같은 경고(저장은 막지 않음). */
  warning?: string | null;
}
export interface RrnInputProps extends FieldBaseProps {
  analyze: (front6: string, back7: string) => RrnAnalysisResult;
  onChange: (v: RrnValue) => void;
  defaultFront6?: string;
  defaultBack7?: string;
  disabled?: boolean;
  revealLabel?: { show: string; hide: string };
}

const digits = (s: string, n: number) => s.replace(/\D/g, '').slice(0, n);

export function RrnInput({
  analyze,
  onChange,
  defaultFront6 = '',
  defaultBack7 = '',
  disabled,
  revealLabel = { show: '보기', hide: '가리기' },
  ...field
}: RrnInputProps) {
  const [front6, setFront] = useState(defaultFront6);
  const [back7, setBack] = useState(defaultBack7);
  const [revealed, setRevealed] = useState(false);
  const backRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const result = analyze(front6, back7);
  const emit = (f: string, b: string) => {
    setFront(f);
    setBack(b);
    onChange({ front6: f, back7: b, valid: analyze(f, b).valid });
  };
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget === toggleRef.current || e.relatedTarget === backRef.current) return;
    setRevealed(false);
  };
  const common = { autoComplete: 'off', spellCheck: false, disabled, onBlur } as const;

  return (
    <Field {...field} labelAs="span">
      {(ctrl) => (
        <>
          <div role="group" aria-label="주민등록번호" className={styles.row}>
            <input
              {...common}
              type="text"
              inputMode="numeric"
              aria-label="주민등록번호 앞 6자리"
              aria-invalid={ctrl['aria-invalid']}
              className={styles.input}
              data-invalid={field.error ? '' : undefined}
              value={front6}
              onChange={(e) => {
                const f = digits(e.target.value, 6);
                emit(f, back7);
                if (f.length === 6) backRef.current?.focus();
              }}
            />
            <span aria-hidden className={styles.dash}>
              -
            </span>
            <input
              {...common}
              ref={backRef}
              type={revealed ? 'text' : 'password'}
              inputMode="numeric"
              aria-label="주민등록번호 뒤 7자리"
              aria-invalid={ctrl['aria-invalid']}
              className={styles.input}
              data-invalid={field.error ? '' : undefined}
              value={back7}
              onChange={(e) => emit(front6, digits(e.target.value, 7))}
            />
            <Button
              ref={toggleRef}
              variant="ghost"
              className={styles.toggle}
              aria-pressed={revealed}
              onMouseDown={(e) => e.preventDefault()}
              disabled={disabled}
              onClick={() => setRevealed((r) => !r)}
            >
              {revealed ? revealLabel.hide : revealLabel.show}
            </Button>
          </div>
          {result.warning ? <p className={styles.warning}>{result.warning}</p> : null}
        </>
      )}
    </Field>
  );
}
