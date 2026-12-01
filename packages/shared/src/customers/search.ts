// 고객 검색·정렬. 이름(부분 일치·초성), 전화번호(숫자 부분 일치). 삭제된 고객은 빼고 돌려준다.
import type { Customer } from './types.js';

const CHOSEONG = [
  'ㄱ',
  'ㄲ',
  'ㄴ',
  'ㄷ',
  'ㄸ',
  'ㄹ',
  'ㅁ',
  'ㅂ',
  'ㅃ',
  'ㅅ',
  'ㅆ',
  'ㅇ',
  'ㅈ',
  'ㅉ',
  'ㅊ',
  'ㅋ',
  'ㅌ',
  'ㅍ',
  'ㅎ',
] as const;
const CHOSEONG_SET = new Set<string>(CHOSEONG);
const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;

/** 완성형 한글 한 글자의 초성. 한글이 아니면 null. */
export function choseongOf(ch: string): string | null {
  const code = ch.charCodeAt(0);
  if (code < HANGUL_START || code > HANGUL_END) return null;
  return CHOSEONG[Math.floor((code - HANGUL_START) / 588)] ?? null;
}

/** '홍길동' → 'ㅎㄱㄷ'. 한글이 아닌 글자는 그대로 둔다. */
export function toChoseong(text: string): string {
  return [...text].map((ch) => choseongOf(ch) ?? ch).join('');
}

const fold = (s: string) => s.normalize('NFC').replace(/\s+/g, '').toLowerCase();

/**
 * 이름에 검색어가 들어 있는지. 글자마다 '같은 글자' 또는 '검색어 글자가 자음이고 이름 글자의 초성'이면 맞는 것으로 본다.
 * 그래서 '길동', 'ㄱㄷ', '홍ㄱ동' 모두 '홍길동'에 맞는다. 공백·대소문자는 무시한다.
 */
export function matchesName(name: string, query: string): boolean {
  const n = [...fold(name)];
  const q = [...fold(query)];
  if (q.length === 0) return true;
  outer: for (let i = 0; i + q.length <= n.length; i++) {
    for (let j = 0; j < q.length; j++) {
      const qc = q[j]!;
      const nc = n[i + j]!;
      if (qc === nc) continue;
      if (CHOSEONG_SET.has(qc) && choseongOf(nc) === qc) continue;
      continue outer;
    }
    return true;
  }
  return false;
}

/** 검색어가 숫자·하이픈·공백·+ 로만 되어 있고 숫자가 3개 이상이면 전화번호 검색으로 본다. */
export function isPhoneQuery(query: string): boolean {
  return /^[\d\s+-]+$/.test(query) && query.replace(/\D/g, '').length >= 3;
}

export function matchesCustomer(customer: Customer, query: string): boolean {
  const q = query.trim();
  if (q === '') return true;
  if (isPhoneQuery(q)) {
    return customer.phone !== null && customer.phone.includes(q.replace(/\D/g, ''));
  }
  return matchesName(customer.name, q);
}

export type CustomerSort = 'name' | 'recent';

export interface SearchCustomersOptions {
  /** name: 이름 가나다순(같으면 생년월일), recent: 최근 수정순. 기본 recent. */
  sort?: CustomerSort;
  /** 삭제된 고객도 포함. 기본 false. */
  includeDeleted?: boolean;
}

const nameCollator = new Intl.Collator('ko');

export function searchCustomers(
  customers: readonly Customer[],
  query: string,
  options: SearchCustomersOptions = {},
): Customer[] {
  const { sort = 'recent', includeDeleted = false } = options;
  const hits = customers.filter((c) => (includeDeleted || c.deletedAt === null) && matchesCustomer(c, query));
  if (sort === 'name') {
    return hits.sort(
      (a, b) => nameCollator.compare(a.name, b.name) || (a.birthDate ?? '').localeCompare(b.birthDate ?? ''),
    );
  }
  return hits.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}
