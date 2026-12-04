// 증권 바인더 속지: 고객·설계사 정보로 칸을 채우는 순수 로직
import { BINDER_COMPANY, BINDER_TEMPLATE_KEYS, BINDER_TEMPLATES, type BinderTemplateKey } from '@inzent/shared';

export const isTemplateKey = (v: string): v is BinderTemplateKey =>
  (BINDER_TEMPLATE_KEYS as readonly string[]).includes(v);

/** 펫 사진: 렌더러·상태 검사가 받는 형식, data URL 이 5MB(상태 상한)를 넘지 않는 크기 */
export const PET_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const PET_PHOTO_MAX_BYTES = 3_500_000;
/** 펫 칸 한 개 글자 상한(상태 검사와 같다) */
export const PET_TEXT_MAX = 2000;

export const templateOptions = BINDER_TEMPLATE_KEYS.map((k) => ({
  value: k,
  label: `${BINDER_TEMPLATES[k].name} · ${BINDER_TEMPLATES[k].summary}`,
}));

/** 속지에 들어가는 글자 칸 */
export type BinderField = 'customerName' | 'plannerName' | 'phone' | 'faxOrEmail' | 'companyName';
export type BinderFields = Record<BinderField, string>;

/** 소속: 1인 조직은 INZENT, 여럿이 쓰는 조직은 'INZENT / 조직 이름' */
export function companyOf(membership: { tenantName: string; kind: string } | null): string {
  return membership?.kind === 'org' && membership.tenantName
    ? `${BINDER_COMPANY} / ${membership.tenantName}`
    : BINDER_COMPANY;
}

/** 자동으로 채울 값(고객·로그인한 설계사·조직) */
export function autoFields(
  customerName: string | null,
  me: { name: string; email: string; phone?: string | null } | null,
  membership: { tenantName: string; kind: string } | null,
): BinderFields {
  return {
    customerName: customerName ?? '',
    plannerName: me?.name ?? '',
    phone: me?.phone ?? '',
    faxOrEmail: me?.email ?? '',
    companyName: companyOf(membership),
  };
}

/** 손댄 칸 하나를 되돌린다(다시 자동 값을 따른다) */
export function untype(typed: Partial<BinderFields>, field: BinderField): Partial<BinderFields> {
  const next = { ...typed };
  delete next[field];
  return next;
}
