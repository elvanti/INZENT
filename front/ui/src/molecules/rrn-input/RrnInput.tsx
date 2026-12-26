// 주민등록번호 13자리 입력(앞6-뒤7). 로직 없음: 유효성·체크섬은 부모가 주는 analyze(@yuzu/shared analyzeRrn 기반)가 판단한다.
// 뒤 7자리는 기본 가림, 보기 토글, 포커스가 입력·토글 밖으로 나가면 다시 가린다. 값은 로그·aria에 넣지 않는다.
import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { Button } from '../../atoms/button';
import { Field, type FieldBaseProps } from '../field';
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
  const rowRef = useRef<HTMLDivElement>(null);
  // 편집 화면은 값을 불러오기 전에 이 칸을 그린다 — 사용자가 아직 고치지 않았으면 늦게 온 기본값을 받아들인다
  // (빈 기본값을 들고 있다가 앞자리만 고치면 빈 뒷자리를 내보내 불러온 값을 지웠다)
  const edited = useRef(false);
  useEffect(() => {
    if (edited.current) return;
    setFront(defaultFront6);
    setBack(defaultBack7);
  }, [defaultFront6, defaultBack7]);

  const result = analyze(front6, back7);
  const emit = (f: string, b: string) => {
    edited.current = true;
    setFront(f);
    setBack(b);
    onChange({ front6: f, back7: b, valid: analyze(f, b).valid });
  };
  // 포커스가 이 칸(두 입력·보기 버튼) 밖으로 나갈 때만 가린다. 버튼에도 단다(버튼에서 나가도 가린다)
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget instanceof Node && rowRef.current?.contains(e.relatedTarget)) return;
    setRevealed(false);
  };
  const common = { autoComplete: 'off', spellCheck: false, disabled, onBlur } as const;

  return (
    <Field {...field} labelAs="span">
      {(ctrl) => (
        <>
          <div role="group" aria-label="주민등록번호" className={styles.row} ref={rowRef}>
            <input
              {...common}
              type="text"
              inputMode="numeric"
              aria-label="주민등록번호 앞 6자리"
              placeholder="앞 6자리"
              aria-invalid={ctrl['aria-invalid']}
              aria-describedby={ctrl['aria-describedby']}
              aria-required={ctrl['aria-required']}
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
            {/* 보기 단추는 뒷자리 칸 안 오른쪽(시안) */}
            <div className={styles.back}>
              <input
                {...common}
                ref={backRef}
                type={revealed ? 'text' : 'password'}
                inputMode="numeric"
                aria-label="주민등록번호 뒤 7자리"
                placeholder="뒤 7자리"
                aria-invalid={ctrl['aria-invalid']}
                aria-describedby={ctrl['aria-describedby']}
                aria-required={ctrl['aria-required']}
                className={styles.input}
                data-invalid={field.error ? '' : undefined}
                value={back7}
                onChange={(e) => emit(front6, digits(e.target.value, 7))}
              />
              <Button
                variant="ghost"
                className={styles.toggle}
                aria-pressed={revealed}
                onMouseDown={(e) => e.preventDefault()}
                onBlur={onBlur}
                disabled={disabled}
                onClick={() => setRevealed((r) => !r)}
              >
                {revealed ? revealLabel.hide : revealLabel.show}
              </Button>
            </div>
          </div>
          {result.warning ? <p className={styles.warning}>{result.warning}</p> : null}
        </>
      )}
    </Field>
  );
}
