import { useEffect, useState } from 'react';
import { Button } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useListCustomersQuery } from '../../customers';

const SEARCH_DEBOUNCE_MS = 300;

/** 적은 이름과 맞는, 담당 설계사의 등록 고객. 고르면 상담이 그 고객과 이어진다(안 고르면 미등록 고객으로 남는다) */
export function CustomerSuggestions({
  name,
  ownerId,
  onPick,
}: {
  name: string;
  ownerId: string;
  onPick: (c: { id: string; name: string; phone: string | null }) => void;
}) {
  // 글자마다 찾지 않고 멈춘 뒤 한 번만 찾는다
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(name.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [name]);
  const found = useListCustomersQuery(
    { q, ownerUserId: ownerId, sort: 'name', limit: 5, offset: 0 },
    { skip: !q || !ownerId },
  );
  const items = q && name.trim() ? (found.currentData?.items ?? []) : [];
  if (!items.length) return null;
  return (
    <ul className={page.list} aria-label="등록된 고객">
      {items.map((c) => (
        <li key={c.id}>
          <Button type="button" variant="secondary" block onClick={() => onPick(c)}>
            {[c.name, c.birthDate, c.phone].filter(Boolean).join(' · ')} 연결
          </Button>
        </li>
      ))}
    </ul>
  );
}
