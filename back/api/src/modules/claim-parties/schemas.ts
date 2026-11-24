// zod 요청·응답 스키마(OpenAPI 원천) 및 청구 당사자 순수 규칙(요구 역할 계산·템플릿 검증·리비전·prefill 길이 보정).
import { createHash } from 'node:crypto';
import {
  deriveClaimPrefillContext,
  PARTY_ROLES,
  parseTemplate,
  resolveParties,
  type ClaimPartyDraft,
  type PartyRequirement,
} from '@bozone/shared';
import { z } from 'zod';
import { HttpError } from '../../plugins/auth.js';

export const PARTY_LIMITS = {
  name: 100,
  phone: 30,
  relationCode: 20,
  jobText: 100,
  workplace: 100,
  address: 300,
} as const;

export const Role = z.enum(PARTY_ROLES);

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((s) => !s.includes('\u0000'), '쓸 수 없는 문자가 있습니다.')
    .transform((s) => s || null)
    .nullable()
    .default(null);

export const PartyIn = z.object({
  role: Role,
  sameAsRole: Role.nullable().default(null),
  customerId: z.uuid().nullable().default(null),
  name: text(PARTY_LIMITS.name),
  phone: z
    .string()
    .trim()
    .max(PARTY_LIMITS.phone)
    .refine((s) => !s.includes('\u0000'), '쓸 수 없는 문자가 있습니다.')
    .transform((s) => (s === '' ? null : /^[0-9\s\-()+.]+$/.test(s) ? s.replace(/\D/g, '') : 'INVALID'))
    .refine((s) => s === null || /^[0-9]{8,12}$/.test(s), '전화번호는 숫자 8~12자리입니다.')
    .nullable()
    .default(null),
  relationCode: text(PARTY_LIMITS.relationCode),
  jobText: text(PARTY_LIMITS.jobText),
  workplace: text(PARTY_LIMITS.workplace),
  address: text(PARTY_LIMITS.address),
});

export const PartyOut = z.object({
  role: Role,
  sameAsRole: Role.nullable(),
  customerId: z.uuid().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  relationCode: z.string().nullable(),
  jobText: z.string().nullable(),
  workplace: z.string().nullable(),
  address: z.string().nullable(),
});
export type Party = z.infer<typeof PartyOut>;

export const RequirementOut = z.object({
  role: Role,
  label: z.string(),
  required: z.boolean(),
  sameAs: z.array(Role),
});

export const PartiesOut = z.object({
  roles: z.array(RequirementOut),
  items: z.array(PartyOut),
  /** 저장할 때 되돌려 보내는 값. 그 사이 다른 곳에서 바뀌었으면 409 */
  revision: z.string(),
  editable: z.boolean(),
});

export const PrefillOut = z.object({
  items: z.array(PartyOut),
  notices: z.array(z.object({ role: Role, code: z.string(), message: z.string() })),
});

export const SetPartiesBody = z.object({
  revision: z.string().max(64),
  items: z.array(PartyIn).max(PARTY_ROLES.length),
});

export const PARTY_KEYS = [
  'role',
  'sameAsRole',
  'customerId',
  'name',
  'phone',
  'relationCode',
  'jobText',
  'workplace',
  'address',
] as const satisfies readonly (keyof Party)[];

export const revisionOf = (items: Party[]): string =>
  createHash('sha256')
    .update(JSON.stringify(items.map((p) => PARTY_KEYS.map((k) => p[k]))))
    .digest('base64url')
    .slice(0, 22);

export const samePerson = (a: Party, b: Party): boolean => PARTY_KEYS.every((k) => a[k] === b[k]);

export interface ClaimTemplateContextInput {
  accidentType: string | null;
  accidentDate: string | null;
  values: Record<string, unknown>;
  schema: unknown;
  insuredBirthDate: string | null;
}

export function requirements(c: ClaimTemplateContextInput, nowIso: string): PartyRequirement[] {
  const p = parseTemplate(c.schema, { lines: 'any' });
  if (!p.ok) throw new HttpError(500, 'template_broken', '청구 양식 정의가 올바르지 않습니다.');
  const derived = deriveClaimPrefillContext({
    insuredBirthDate: c.insuredBirthDate,
    accidentDate: c.accidentDate,
    now: nowIso,
  });
  // 고객 미연결·생년월일 없음이면 저장된 친권 행사 값(미성년일 때만 저장 가능)으로 미성년 맥락을 복원한다
  const context = {
    ...(c.accidentType ? { accident_type: c.accidentType } : {}),
    ...derived,
    ...(derived.insured_is_minor === undefined && c.values.guardian_mode != null ? { insured_is_minor: true } : {}),
  };
  return resolveParties(p.template, c.values as never, context as never);
}

/** 역할·동일 규칙(템플릿) 검사. 필수 누락은 저장을 막지 않는다(작성 중 저장) */
export function checkAgainstTemplate(items: Party[], reqs: PartyRequirement[]): void {
  const byRole = new Map(reqs.map((r) => [r.role, r]));
  if (new Set(items.map((p) => p.role)).size !== items.length)
    throw new HttpError(400, 'invalid_party', '같은 역할이 두 번 있습니다.');
  for (const p of items) {
    const r = byRole.get(p.role);
    if (!r) throw new HttpError(400, 'invalid_party', `이 청구 양식에 없는 역할입니다: ${p.role}`);
    if (p.sameAsRole) {
      if (!r.same_as.includes(p.sameAsRole))
        throw new HttpError(400, 'invalid_party', `${r.label}은(는) 그 역할과 동일로 둘 수 없습니다.`);
      const target = items.find((x) => x.role === p.sameAsRole);
      // 동일의 동일은 허용하지 않는다(고리·빈 대상 방지)
      if (!target || target.sameAsRole)
        throw new HttpError(400, 'invalid_party', `${r.label}이(가) 가리키는 역할의 정보가 없습니다.`);
      if (PARTY_KEYS.some((k) => k !== 'role' && k !== 'sameAsRole' && p[k] !== null))
        throw new HttpError(400, 'invalid_party', '"동일"로 둔 역할에는 다른 값을 적을 수 없습니다.');
    } else if (!p.name) throw new HttpError(400, 'invalid_party', `${r.label}의 이름을 적어 주세요.`);
  }
}

const clip = (s: string | null, max: number): string | null => {
  if (s === null) return null;
  const trimmed = s.trim();
  return trimmed ? trimmed.slice(0, max).trim() || null : null;
};

/** 고객 DB 장문 필드가 PartyIn 저장 상한을 넘지 않도록 자른다 */
export function clipPrefillDraft(d: ClaimPartyDraft): Party {
  return {
    role: d.role,
    sameAsRole: d.sameAsRole,
    customerId: d.customerId,
    name: clip(d.name, PARTY_LIMITS.name),
    phone: d.phone,
    relationCode: clip(d.relationCode, PARTY_LIMITS.relationCode),
    jobText: clip(d.jobText, PARTY_LIMITS.jobText),
    workplace: clip(d.workplace, PARTY_LIMITS.workplace),
    address: clip(d.address, PARTY_LIMITS.address),
  };
}
