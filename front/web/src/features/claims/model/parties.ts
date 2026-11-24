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

export const PARTY_FIELD_MAX: Record<(typeof PARTY_TEXT_FIELDS)[number], number> = {
  name: 100,
  phone: 30,
  relationCode: 20,
  jobText: 100,
  workplace: 100,
  address: 300,
};

const FIELD_LABELS: Record<(typeof PARTY_TEXT_FIELDS)[number], string> = {
  name: '이름',
  phone: '전화번호',
  relationCode: '피보험자와의 관계',
  jobText: '직업',
  workplace: '직장',
  address: '주소',
};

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

/** 저장 전 클라이언트 검증(백엔드 PartyIn + checkAgainstTemplate 규칙 반영). 문제 없으면 null */
export function validateParties(items: readonly Party[], roles: readonly PartyRoleInfo[]): string | null {
  const byRole = new Map(roles.map((r) => [r.role, r]));
  const byItem = new Map(items.map((p) => [p.role, p]));
  const labelOf = (role: Party['role']) => byRole.get(role)?.label ?? role;

  for (const p of items) {
    if (isEmptyParty(p)) continue;
    const label = labelOf(p.role);
    if (p.sameAsRole) {
      const roleInfo = byRole.get(p.role);
      const targetLabel = labelOf(p.sameAsRole);
      if (roleInfo && !roleInfo.sameAs.includes(p.sameAsRole)) {
        return `${label}: ${targetLabel}와(과) 동일로 둘 수 없습니다.`;
      }
      const target = byItem.get(p.sameAsRole);
      if (!target || isEmptyParty(target)) {
        return `${label}: ${targetLabel} 정보를 먼저 입력해 주세요.`;
      }
      if (target.sameAsRole) {
        return `${label}: ${targetLabel}도 다른 역할과 동일로 되어 있어 연쇄로 연결할 수 없습니다.`;
      }
      continue;
    }

    if (!(p.name ?? '').trim()) {
      return `${label}: 이름을 입력해 주세요.`;
    }

    for (const k of PARTY_TEXT_FIELDS) {
      const raw = p[k];
      if (!raw) continue;
      if (raw.includes('\u0000')) {
        return `${label}: 쓸 수 없는 문자가 포함되어 있습니다.`;
      }
      const trimmed = raw.trim();
      if (trimmed.length > PARTY_FIELD_MAX[k]) {
        const fieldLabel = p.role === 'insured' && k === 'relationCode' ? '관계' : FIELD_LABELS[k];
        return `${label}: ${fieldLabel}은(는) ${PARTY_FIELD_MAX[k]}자 이하로 입력해 주세요.`;
      }
    }

    const phone = (p.phone ?? '').trim();
    if (phone) {
      if (!/^[0-9\s\-()+.]+$/.test(phone)) {
        return `${label}: 전화번호는 숫자와 기호(-, 공백, 괄호)만 입력할 수 있습니다.`;
      }
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 12) {
        return `${label}: 전화번호는 숫자 8~12자리여야 합니다.`;
      }
    }
  }
  return null;
}
