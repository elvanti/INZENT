// 선택지(value·label) 목록 편집: 추가·지우기·순서. value 는 저장되는 값이라 배치의 체크 칸이 이 값을 가리킨다.
import { Button, TextField } from '@bozone/ui';
import { move } from '../model/template-edit';
import styles from './edit.module.css';

export interface Option {
  value: string;
  label: string;
}

export function OptionsEditor({
  options,
  onChange,
  label = '선택지',
}: {
  options: readonly Option[];
  onChange: (next: Option[]) => void;
  label?: string;
}) {
  const set = (i: number, o: Option) => onChange(options.map((x, k) => (k === i ? o : x)));
  return (
    <div className={styles.stack}>
      <span className={styles.hint}>{label} (값은 저장·배치용 영문, 이름은 화면 표시)</span>
      {options.map((o, i) => (
        <div key={i} className={styles.optRow}>
          <TextField label="값" value={o.value} onChange={(e) => set(i, { ...o, value: e.target.value })} />
          <TextField label="이름" value={o.label} onChange={(e) => set(i, { ...o, label: e.target.value })} />
          <div className={styles.row}>
            <Button variant="ghost" aria-label="위로" onClick={() => onChange(move(options, i, -1))}>
              ↑
            </Button>
            <Button variant="ghost" aria-label="아래로" onClick={() => onChange(move(options, i, 1))}>
              ↓
            </Button>
            <Button variant="ghost" onClick={() => onChange(options.filter((_, k) => k !== i))}>
              빼기
            </Button>
          </div>
        </div>
      ))}
      <div>
        <Button
          variant="secondary"

          onClick={() =>
            onChange([...options, { value: `option_${options.length + 1}`, label: `선택지 ${options.length + 1}` }])
          }
        >
          선택지 추가
        </Button>
      </div>
    </div>
  );
}
