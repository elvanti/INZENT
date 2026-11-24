// 청구 당사자 화면 모델(FN-043, UI 비의존)
import type {
  ListClaimPartiesApiResponse,
  PrefillClaimPartiesApiResponse,
  SetClaimPartiesApiArg,
} from '../../../platform/api/generated';

export type PartyRoleInfo = ListClaimPartiesApiResponse['roles'][number];
export type Party = ListClaimPartiesApiResponse['items'][number];
export type PartyNotice = PrefillClaimPartiesApiResponse['notices'][number];
export type PartyInput = SetClaimPartiesApiArg['body']['items'][number];

export const PARTY_TEXT_FIELDS = ['name', 'phone', 'relationCode', 'jobText', 'workplace', 'address'] as const;
export const emptyParty = (role: Party['role']): Party => ({
  role,
  sameAsRole: null,
  customerId: null,
  name: null,
  phone: null,
  relationCode: null,
  jobText: null,
  workplace: null,
  address: null,
});
export const isEmptyParty = (p: Party) =>
  !p.sameAsRole && !p.customerId && PARTY_TEXT_FIELDS.every((k) => !(p[k] ?? '').trim());

/** 자동 채움 합치기: 비어 있는 역할만 채운다(직접 적었거나 고른 사람은 덮지 않는다) */
export function mergePrefill(current: Party[], prefill: Party[]): { items: Party[]; filled: number } {
  let filled = 0;
  const items = current.map((c) => {
    const p = prefill.find((x) => x.role === c.role);
    if (!p || !isEmptyParty(c)) return c;
    filled += 1;
    return p;
  });
  return { items, filled };
}

/** 보낼 값: 빈 역할은 빼고 빈 문자열은 null. 같은 사람의 글자만 바뀌면 서버가 그 행만 고친다 */
export const toInput = (items: Party[]): PartyInput[] => items.filter((p) => !isEmptyParty(p));

/** 이름을 바꾸면 다른 사람일 수 있으므로 고객 연결을 끊는다(옛 고객의 주민번호 앞자리가 따라가지 않게) */
export const editText = (p: Party, key: (typeof PARTY_TEXT_FIELDS)[number], value: string): Party => ({
  ...p,
  [key]: value || null,
  ...(key === 'name' && value !== p.name ? { customerId: null } : {}),
});
