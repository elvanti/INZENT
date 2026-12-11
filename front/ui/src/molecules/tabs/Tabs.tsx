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
  'aria-label': ariaLabel,
}: {
  value: T;
  onValueChange: (value: T) => void;
  items: TabItem<T>[];
  'aria-label'?: string;
}) {
  const [seen, setSeen] = useState<ReadonlySet<T>>(() => new Set([value]));
  if (!seen.has(value)) setSeen(new Set([...seen, value]));
  return (
    <RadixTabs.Root className={styles.root} value={value} onValueChange={(v) => onValueChange(v as T)}>
      <RadixTabs.List className={styles.list} aria-label={ariaLabel}>
        {items.map((t) => (
          <RadixTabs.Trigger key={t.value} value={t.value} className={styles.trigger}>
            {t.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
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
