import { useEffect, useId, useState } from 'react';
import { useListCustomersQuery } from '../../features/customers';
import { SearchIcon } from '../ui/icons';
import s from './SearchBox.module.css';

/** 맨 위 고객 찾기: 입력하면 떠 있는 메뉴에 고객 6명까지. 고객 상세는 아직 v1 화면으로 연다 */
export function SearchBox() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const listId = useId();
  // 글자마다 요청하지 않게 잠깐 멈췄을 때만 찾는다
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200);
    return () => clearTimeout(t);
  }, [text]);
  const res = useListCustomersQuery({ q, sort: 'name', limit: 6, offset: 0 }, { skip: q === '' });
  const items = q === '' ? [] : (res.data?.items ?? []);
  const show = open && q !== '';

  return (
    <div className={s.wrap} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <label className={s.box}>
        <SearchIcon size={18} />
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          placeholder="고객 찾기"
          aria-label="고객 찾기"
          role="combobox"
          aria-expanded={show}
          aria-controls={listId}
          autoComplete="off"
        />
      </label>
      {show && (
        <div className={s.menu} id={listId} role="listbox" aria-label="찾은 고객">
          {items.map((c) => (
            <a key={c.id} className={s.item} href={`/customers/${c.id}`} role="option" aria-selected={false}>
              <span className={s.av}>{c.name.slice(0, 1)}</span>
              <span className={s.name}>{c.name}</span>
              <span className={s.meta}>{c.phone ?? ''}</span>
            </a>
          ))}
          {items.length === 0 && <p className={s.empty}>{res.isFetching ? '찾는 중…' : `'${q}' 고객이 없어요.`}</p>}
        </div>
      )}
    </div>
  );
}
