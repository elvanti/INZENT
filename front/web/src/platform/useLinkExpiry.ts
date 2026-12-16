import { useEffect, useReducer } from 'react';

type TimedLink = { status: string; expiresAt: string };

export const isOpenLink = (link: TimedLink) => link.status === 'pending' || link.status === 'opened';

/** 창을 열어 둔 사이에도 기한이 지난 링크를 닫고 공유와 회수를 그만 보인다. */
export function useLinkExpiry<T extends TimedLink>(items: readonly T[] = []) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const now = Date.now();
  let next = Infinity;
  const links = items.map((link) => {
    if (!isOpenLink(link)) return link;
    const until = Date.parse(link.expiresAt);
    if (until <= now) return { ...link, status: 'expired' };
    if (until < next) next = until;
    return link;
  });
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(refresh, Math.max(0, Math.min(2_147_483_647, next - Date.now())));
    return () => clearTimeout(timer);
  }, [next, now]);
  return links;
}
