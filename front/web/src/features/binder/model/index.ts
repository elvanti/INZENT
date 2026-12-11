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

/**
 * 속지에 묶는 설계사 프로필. 지금은 로그인 정보(/me)와 활성 조직에서 만든다.
 * 프로필 화면이 생기면 이 모양으로만 넘겨 주면 된다(직책은 아직 서버에 칸이 없어 비어 있다).
 */
export type PlannerProfile = {
  name: string;
  title: string;
  company: string;
  phone: string;
  email: string;
};

export function plannerProfile(
  me: { name: string; email: string; phone?: string | null; title?: string | null } | null,
  membership: { tenantName: string; kind: string } | null,
): PlannerProfile {
  return {
    name: me?.name?.trim() ?? '',
    title: me?.title?.trim() ?? '',
    company: companyOf(membership),
    phone: me?.phone?.trim() ?? '',
    email: me?.email?.trim() ?? '',
  };
}

/** 프로필에서 비어 있어 속지에 빠지는 항목(안내용) */
export type ProfileGap = 'name' | 'phone' | 'email';
export function profileGaps(p: PlannerProfile): ProfileGap[] {
  return (['name', 'phone', 'email'] as const).filter((k) => !p[k]);
}

/** 템플릿 칸에 프로필을 묶는다. 직책이 있으면 이름 뒤에 붙인다 */
export function bindProfile(customerName: string | null, p: PlannerProfile): BinderFields {
  return {
    customerName: customerName?.trim() ?? '',
    plannerName: [p.name, p.title].filter(Boolean).join(' '),
    phone: p.phone,
    faxOrEmail: p.email,
    companyName: p.company,
  };
}
