// 쉼표로 나눈 값 목록 입력. 친 글자를 그대로 들고 있어야 쉼표·빈칸을 칠 수 있다(값에서 다시 만들면 쉼표가 사라진다).
import { TextField } from '@inzent/ui';
import { useEffect, useRef, useState } from 'react';

export function ListField<T>({
  label,
  value,
  parse,
  onChange,
}: {
  label: string;
  value: readonly T[];
  /** 한 조각 → 값. undefined 면 버린다 */
  parse: (s: string) => T | undefined;
  onChange: (next: T[]) => void;
}) {
  const shown = value.map(String).join(', ');
  const [text, setText] = useState(shown);
  // 내가 보낸 값이 돌아온 것이면 친 글자를 그대로 둔다
  const sent = useRef(shown);
  useEffect(() => {
    if (shown !== sent.current) setText(shown);
    sent.current = shown;
  }, [shown]);
  return (
    <TextField
      label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const next = e.target.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map(parse)
          .filter((x): x is T => x !== undefined);
        sent.current = next.map(String).join(', ');
        onChange(next);
      }}
    />
  );
}
