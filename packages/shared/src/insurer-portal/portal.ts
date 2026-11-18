import { z } from 'zod';
import { INSURERS, type Insurer, type InsurerCategory } from './data.js';

export type PortalTab = 'all' | InsurerCategory | 'favorites';

const CHOSEONG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

/** 한글 음절을 초성으로 바꾼다. 음절이 아닌 글자는 그대로 둔다. "삼성화재" → "ㅅㅅㅎㅈ" */
export function toInsurerChoseong(text: string): string {
  return [...text]
    .map((ch) => {
      const code = ch.charCodeAt(0) - 0xac00;
      return code >= 0 && code < 11172 ? CHOSEONG[Math.floor(code / 588)] : ch;
    })
    .join('');
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 이름·초성으로 찾는다. "삼성", "ㅅㅅ", "db" 모두 된다. */
export function matchesQuery(insurer: Insurer, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const name = norm(insurer.name);
  return name.includes(q) || toInsurerChoseong(name).includes(q);
}

export function filterInsurers(
  tab: PortalTab,
  query: string,
  favorites: readonly string[],
  insurers: readonly Insurer[] = INSURERS,
): Insurer[] {
  return insurers.filter(
    (i) =>
      (tab === 'all' || (tab === 'favorites' ? favorites.includes(i.id) : i.category === tab)) &&
      matchesQuery(i, query),
  );
}

/** 화면 번호("02-3709-8602~3", "1588-5114")에서 `tel:` 주소를 만든다. 번호로 볼 수 없으면 null. */
export function telHref(number: string): string | null {
  const digits = (number.match(/^[\d-]+/)?.[0] ?? '').replace(/-/g, '');
  return /^\d{8,12}$/.test(digits) ? `tel:${digits}` : null;
}

/** 외부로 여는 주소는 http(s) 만 허용한다(shared 는 DOM lib 가 없어 URL 대신 정규식). */
export function safeUrl(url: string): string | null {
  return /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : null;
}

/** 첫 글자 배지(로고가 없을 때). "NH농협손해보험" → "NH", "삼성화재" → "삼성" */
export function insurerInitials(name: string): string {
  return name.match(/^[A-Za-z]+/)?.[0].slice(0, 3) ?? name.slice(0, 2);
}

const KNOWN_IDS = new Set(INSURERS.map((i) => i.id));

/** 저장된 즐겨찾기(localStorage)를 검증한다. 모르는 id·깨진 값은 버린다. */
export function parseFavorites(input: unknown): string[] {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch {
      return [];
    }
  }
  const parsed = z.array(z.string().max(64)).max(INSURERS.length).safeParse(value);
  return parsed.success ? [...new Set(parsed.data.filter((id) => KNOWN_IDS.has(id)))] : [];
}

export function toggleFavorite(favorites: readonly string[], id: string): string[] {
  return favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id];
}
