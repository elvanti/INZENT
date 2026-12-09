import type { ReactNode } from 'react';
import { Tabs as RadixTabs } from 'radix-ui';
import styles from './Tabs.module.css';

export type TabItem<T extends string> = { value: T; label: string; content: ReactNode };

/** 탭 묶음. 고른 탭은 부모가 쥔다(주소의 ?tab= 등). 동작·접근성은 Radix, 모양은 모듈 CSS */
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
  return (
    <RadixTabs.Root className={styles.root} value={value} onValueChange={(v) => onValueChange(v as T)}>
      <RadixTabs.List className={styles.list} aria-label={ariaLabel}>
        {items.map((t) => (
          <RadixTabs.Trigger key={t.value} value={t.value} className={styles.trigger}>
            {t.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {items.map((t) => (
        <RadixTabs.Content key={t.value} value={t.value} className={styles.content}>
          {t.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
