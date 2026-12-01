// 청구 템플릿 DSL v1 (schemaVersion: 1)
// 원천: data/claim-templates/<line>/v<N>.json → ref.claim_template.schema  (UNIQUE(line, version))
// 청구 방식은 V2 하나(D-006a): mode 개념 없음.
// 규칙(plan/extensibility.md §3): field.key 는 영구 식별자. 라벨은 바꿔도 key 는 바꾸지 않는다.
import { z } from 'zod';
import { PARTY_ROLES } from '../codes.js';

/** app.insurance_line 과 같은 값(plan/schema.md §3-0). parseTemplate 이 기본으로 허용하는 업권. */
export const INSURANCE_LINES = ['non_life', 'life', 'pet', 'liability', 'dental', 'mutual', 'other'] as const;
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
  /** 반복 행(표): 값은 행 객체 배열, 칸 정의는 columns(치과 세부 치료 내역 등) */
  'rows',
] as const;
/** 값 목록(options 또는 codeGroup)이 필요한 타입 */
export const CHOICE_TYPES = ['select', 'radio', 'multi_select'] as const;

export type InsuranceLine = (typeof INSURANCE_LINES)[number];
export type PartyRole = (typeof PARTY_ROLES)[number];
export type FieldType = (typeof FIELD_TYPES)[number];

const KEY = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/, 'snake_case 소문자 key');
const TEXT = z.string().min(1);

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
export const OptionSchema = z.object({ value: TEXT, label: TEXT }).strict();

/** rows 타입의 칸. 한 칸 = 단순 타입 하나(중첩 표·민감 칸 없음). */
export const ROW_COLUMN_TYPES = ['text', 'number', 'date', 'select', 'radio'] as const;
export const RowColumnSchema = z
  .object({
    key: KEY,
    type: z.enum(ROW_COLUMN_TYPES),
    label: TEXT,
    placeholder: TEXT.optional(),
    required: z.boolean().default(false),
    maxLength: z.number().int().positive().optional(),
    options: z.array(OptionSchema).min(1).optional(),
  })
  .strict();

export const FieldSchema = z
  .object({
    key: KEY,
    type: z.enum(FIELD_TYPES),
    label: TEXT,
    section: KEY,
    /** 입력 예시. 화면 표시 전용이라 엔진은 해석하지 않는다. */
    placeholder: TEXT.optional(),
    /** 입력란 아래 안내 문구. 화면 표시 전용. */
    helpText: TEXT.optional(),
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
    /** rows 전용: 칸 정의와 최대 행 수 */
    columns: z.array(RowColumnSchema).min(1).optional(),
    maxRows: z.number().int().positive().max(50).optional(),
    deprecated: z.boolean().default(false),
  })
  .strict();

export const PartySchema = z
  .object({
    role: z.enum(PARTY_ROLES),
    label: TEXT,
    required: z.boolean().default(false),
    required_when: ConditionSchema.optional(),
    /** 서명 대상 여부 */
    signature: z.boolean().default(false),
    /** "○○와 동일" 토글로 대체 가능한 역할 */
    same_as: z.array(z.enum(PARTY_ROLES)).default([]),
  })
  .strict();

export const SectionSchema = z.object({ key: KEY, label: TEXT, description: TEXT.optional() }).strict();

export const AttachmentsSchema = z
  .object({
    maxPages: z.number().int().positive().max(50),
    /** 함께 내면 좋은 서류 안내. 화면 표시 전용. */
    recommendedDocs: z.array(TEXT).default([]),
  })
  .strict();

export const TemplateSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** 업권. 허용 목록 검사는 parseTemplate 이 한다(기본 INSURANCE_LINES). */
    line: KEY,
    version: z.number().int().nonnegative(),
    status: z.enum(TEMPLATE_STATUSES),
    title: TEXT,
    /** 조건식에서 참조 가능한 템플릿 외부 값(청구 고정 컬럼·파생값) */
    contextKeys: z.array(KEY).default([]),
    sections: z.array(SectionSchema).min(1),
    fields: z.array(FieldSchema),
    parties: z.array(PartySchema).min(1),
    attachments: AttachmentsSchema,
  })
  .strict();

export type FieldOption = z.infer<typeof OptionSchema>;
export type Field = z.infer<typeof FieldSchema>;
export type RowColumn = z.infer<typeof RowColumnSchema>;
export type Party = z.infer<typeof PartySchema>;
export type Section = z.infer<typeof SectionSchema>;
type TemplateShape = z.infer<typeof TemplateSchema>;
/**
 * parseTemplate 을 통과한 템플릿. L 은 허용 업권 집합이고 기본값은 DB enum 과 같은 InsuranceLine.
 * 엔진 함수는 업권을 가리지 않으므로 ClaimTemplate<string> 을 받는다.
 */
export type ClaimTemplate<L extends string = InsuranceLine> = Omit<TemplateShape, 'line'> & { line: L };
export type TemplateInput = z.input<typeof TemplateSchema>;
