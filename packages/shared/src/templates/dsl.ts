// 청구 템플릿 DSL v1 (schemaVersion: 1)
// 원천: data/claim-templates/<line>/v<N>.json → ref.claim_template.schema  (UNIQUE(line, version))
// 청구 방식은 V2 하나(D-006a): mode 개념 없음.
// 규칙(plan/extensibility.md §3): field.key 는 영구 식별자. 라벨은 바꿔도 key 는 바꾸지 않는다.
import { z } from 'zod';
import { PARTY_ROLES } from '../codes.js';

export const INSURANCE_LINES = ['non_life', 'life', 'pet', 'liability'] as const;
export const TEMPLATE_STATUSES = ['draft', 'published', 'retired'] as const;

export const FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'time',
  'phone',
  'rrn',
  'select',
  'radio',
  'multi_select',
  'boolean',
] as const;
/** 값 목록(options 또는 codeGroup)이 필요한 타입 */
export const CHOICE_TYPES = ['select', 'radio', 'multi_select'] as const;

export type InsuranceLine = (typeof INSURANCE_LINES)[number];
export type PartyRole = (typeof PARTY_ROLES)[number];
export type FieldType = (typeof FIELD_TYPES)[number];

const KEY = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/, 'snake_case 소문자 key');

// ── 조건식 ───────────────────────────────────────────────
// 참조 대상: 템플릿 field key 또는 contextKeys(고정 컬럼·파생값, 예: accident_type, insured_is_minor)
const Scalar = z.union([z.string(), z.number(), z.boolean()]);

export type Condition =
  | { field: string; eq: string | number | boolean }
  | { field: string; ne: string | number | boolean }
  | { field: string; in: (string | number | boolean)[] }
  | { field: string; filled: boolean }
  /** multi_select 값(배열)에 해당 값이 포함 */
  | { field: string; has: string }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ field: KEY, eq: Scalar }).strict(),
    z.object({ field: KEY, ne: Scalar }).strict(),
    z.object({ field: KEY, in: z.array(Scalar).min(1) }).strict(),
    z.object({ field: KEY, filled: z.boolean() }).strict(),
    z.object({ field: KEY, has: z.string().min(1) }).strict(),
    z.object({ all: z.array(ConditionSchema).min(1) }).strict(),
    z.object({ any: z.array(ConditionSchema).min(1) }).strict(),
    z.object({ not: ConditionSchema }).strict(),
  ]),
);

// ── 필드·당사자·섹션 ─────────────────────────────────────
export const OptionSchema = z.object({ value: z.string().min(1), label: z.string().min(1) }).strict();

export const FieldSchema = z
  .object({
    key: KEY,
    type: z.enum(FIELD_TYPES),
    label: z.string().min(1),
    section: KEY,
    /** true 면 values_enc 로 분리 저장. rrn 타입은 항상 민감. */
    sensitive: z.boolean().default(false),
    required: z.boolean().default(false),
    required_when: ConditionSchema.optional(),
    visible_when: ConditionSchema.optional(),
    maxLength: z.number().int().positive().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    options: z.array(OptionSchema).min(1).optional(),
    /** ref.code 그룹. 값 검증은 코드 목록을 주입받아 수행. */
    codeGroup: KEY.optional(),
    /** UI 전용 위젯 힌트(예: 'accident_cause_mode'). 엔진은 해석하지 않음. */
    widget: z.string().optional(),
    deprecated: z.boolean().default(false),
  })
  .strict();

export const PartySchema = z
  .object({
    role: z.enum(PARTY_ROLES),
    label: z.string().min(1),
    required: z.boolean().default(false),
    required_when: ConditionSchema.optional(),
    /** 서명 대상 여부 */
    signature: z.boolean().default(false),
    /** "○○와 동일" 토글로 대체 가능한 역할 */
    same_as: z.array(z.enum(PARTY_ROLES)).default([]),
  })
  .strict();

export const SectionSchema = z.object({ key: KEY, label: z.string().min(1) }).strict();

export const TemplateSchema = z
  .object({
    schemaVersion: z.literal(1),
    line: z.enum(INSURANCE_LINES),
    version: z.number().int().nonnegative(),
    status: z.enum(TEMPLATE_STATUSES),
    title: z.string().min(1),
    /** 조건식에서 참조 가능한 템플릿 외부 값(청구 고정 컬럼·파생값) */
    contextKeys: z.array(KEY).default([]),
    sections: z.array(SectionSchema).min(1),
    fields: z.array(FieldSchema),
    parties: z.array(PartySchema).min(1),
    attachments: z.object({ maxPages: z.number().int().positive().max(50) }).strict(),
  })
  .strict();

export type Field = z.infer<typeof FieldSchema>;
export type Party = z.infer<typeof PartySchema>;
export type Section = z.infer<typeof SectionSchema>;
export type ClaimTemplate = z.infer<typeof TemplateSchema>;
export type TemplateInput = z.input<typeof TemplateSchema>;
