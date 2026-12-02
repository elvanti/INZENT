// 고객 검색 콤보박스. 검색은 prop 함수로 주입(ui는 API·shared를 모른다). 표시용 문자열만 받는다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../shadcn/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '../../shadcn/command';
import { Popover, PopoverContent, PopoverTrigger } from '../../shadcn/popover';
import { StatusBadge } from '../../atoms/status-badge';

const SEARCH_DEBOUNCE_MS = 250;

export interface CustomerComboboxItem {
  id: string;
  name: string;
  /** 이미 마스킹된 전화번호. */
  maskedPhone: string;
  consentLabel: string;
  consentTone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

export interface CustomerComboboxProps {
  search: (q: string) => Promise<CustomerComboboxItem[]>;
  value: CustomerComboboxItem | null;
  onSelect: (item: CustomerComboboxItem) => void;
  /** 결과 없을 때 "빠른 고객 등록" 동작. 없으면 버튼 숨김. */
  onQuickCreate?: (query: string) => void;
  placeholder?: string;
  /** 빠른 등록 자리에 직접 넣을 노드(선택). */
  quickCreateSlot?: ReactNode;
}

export function CustomerCombobox({
  search,
  value,
  onSelect,
  onQuickCreate,
  quickCreateSlot,
  placeholder = '고객 검색',
}: CustomerComboboxProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<CustomerComboboxItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const searchRef = useRef(search);
  // 렌더 중에 ref 를 쓰지 않는다(버려진 렌더의 함수가 남을 수 있다) — 커밋 뒤에 맞춘다
  useEffect(() => {
    searchRef.current = search;
  }, [search]);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    setLoading(true);
    const t = setTimeout(() => {
      searchRef
        .current(q)
        .then((r) => !stale && (setItems(r), setFailed(false), setSearched(true)))
        .catch(() => !stale && (setItems([]), setFailed(true), setSearched(true)))
        .finally(() => !stale && setLoading(false));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-start">
          {value ? `${value.name} ${value.maskedPhone}` : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder="이름 또는 전화번호" />
          <CommandList>
            {loading && (
              <div role="status" className="p-3 text-sm text-muted-foreground">
                검색 중…
              </div>
            )}
            {!loading && failed && (
              <div role="alert" className="p-3 text-sm text-destructive">
                검색에 실패했습니다. 다시 시도하세요
              </div>
            )}
            {!loading && !failed && searched && items.length === 0 && (
              <CommandEmpty>
                <div className="flex flex-col items-center gap-2 p-2">
                  <span>검색 결과가 없습니다</span>
                  {quickCreateSlot}
                  {onQuickCreate && (
                    <Button type="button" size="sm" onClick={() => onQuickCreate(q)}>
                      빠른 고객 등록
                    </Button>
                  )}
                </div>
              </CommandEmpty>
            )}
            {!loading &&
              items.map((it) => (
                <CommandItem
                  key={it.id}
                  value={it.id}
                  onSelect={() => {
                    onSelect(it);
                    setOpen(false);
                  }}
                >
                  <span className="font-medium">{it.name}</span>
                  <span className="text-muted-foreground">{it.maskedPhone}</span>
                  <StatusBadge tone={it.consentTone} className="ml-auto">
                    {it.consentLabel}
                  </StatusBadge>
                </CommandItem>
              ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
