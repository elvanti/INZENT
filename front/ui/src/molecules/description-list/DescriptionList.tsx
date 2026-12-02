import type { ReactNode } from 'react';
import { cn } from '../../shadcn/utils';

export type DescriptionItem = { label: ReactNode; value: ReactNode };

/** 라벨-값 쌍(dl). 값이 비면 '-'. */
export function DescriptionList({ items, className }: { items: DescriptionItem[]; className?: string }) {
  return (
    <dl data-slot="description-list" className={cn('grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm', className)}>
      {items.map((it, i) => (
        <div key={i} className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-muted-foreground">{it.label}</dt>
          <dd className="min-w-0 break-words">
            {it.value === null || it.value === undefined || it.value === '' ? '-' : it.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
