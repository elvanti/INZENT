import { useState, type ReactNode } from 'react';
import { Tabs as RadixTabs } from 'radix-ui';
import styles from './Tabs.module.css';

export type TabItem<T extends string> = { value: T; label: string; content: ReactNode };

/**
 * 탭 묶음. 고른 탭은 부모가 쥔다(주소의 ?tab= 등). 동작·접근성은 Radix, 모양은 모듈 CSS.
 * 한 번 연 탭은 숨겨 둘 뿐 지우지 않는다(다녀와도 입력·불러온 자료가 그대로). 열지 않은 탭은 그리지 않는다.
 */
export function Tabs<T extends string>({
  value,
  onValueChange,
  items,
  variant = 'line',
  start,
  end,
  'aria-label': ariaLabel,
}: {
  value: T;
  onValueChange: (value: T) => void;
  items: TabItem<T>[];
  /** segmented: 흰 알약 안에서 고른 것만 파랗게(시안 08 고객 상세의 화면 나누기) */
  variant?: 'line' | 'segmented';
  /** 탭 줄 왼쪽·오른쪽에 같이 놓을 것(시안 08 고객 상세: 왼쪽 고객 머리, 오른쪽 링크 단추). 있으면 한 줄로 묶는다 */
  start?: ReactNode;
  end?: ReactNode;
  'aria-label'?: string;
}) {
  const [seen, setSeen] = useState<ReadonlySet<T>>(() => new Set([value]));
  if (!seen.has(value)) setSeen(new Set([...seen, value]));
  const list = (
    <RadixTabs.List className={styles.list} aria-label={ariaLabel}>
      {items.map((t) => (
        <RadixTabs.Trigger key={t.value} value={t.value} className={styles.trigger}>
          {t.label}
        </RadixTabs.Trigger>
      ))}
    </RadixTabs.List>
  );
  return (
    <RadixTabs.Root
      className={styles.root}
      data-variant={variant === 'segmented' ? 'segmented' : undefined}
      value={value}
      onValueChange={(v) => onValueChange(v as T)}
    >
      {start || end ? (
        <div className={styles.bar}>
          {start ? <div className={styles.start}>{start}</div> : null}
          {list}
          {end}
        </div>
      ) : (
        list
      )}
      {items.map((t) =>
        seen.has(t.value) ? (
          <RadixTabs.Content
            key={t.value}
            value={t.value}
            className={styles.content}
            forceMount
            hidden={t.value !== value}
          >
            {t.content}
          </RadixTabs.Content>
        ) : null,
      )}
    </RadixTabs.Root>
  );
}
