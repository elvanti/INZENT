// data/ 시드 형식(E4·D-017, TASK-050). 보험사 마스터·업권별 접수 정보(→ ref.insurer·ref.insurer_line, 0006)와
// 보험사별 PDF 양식 배치(→ ref.claim_form_layout, 0007). 청구 템플릿 형식은 templates/dsl.ts(TemplateSchema)가 원천이다.
// DB CHECK와 같은 규칙을 먼저 여기서 막는다(시드 import 잡이 DB 오류로 중간에 멈추지 않게).
import { z } from 'zod';
import { INSURANCE_LINES } from '../templates/dsl.js';

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const TEXT = z.string().trim().min(1);
/** 팩스번호: 숫자만 8~12자리(ref.insurer_line CHECK와 같음). */
export const SEED_FAX_NUMBER = /^[0-9]{8,12}$/;

export const SeedInsurerLineSchema = z
  .object({
    line: z.enum(INSURANCE_LINES),
    claimFaxNumber: z.string().regex(SEED_FAX_NUMBER, '숫자만 8~12자리').nullable().default(null),
    isVirtualFax: z.boolean().default(false),
    faxUnsupportedSince: DATE.nullable().default(null),
    supportsGroupInsurance: z.boolean().default(false),
    claimLimitNote: TEXT.nullable().default(null),
    /** 데이터 출처(보험사 공식 안내 페이지 등). 팩스번호가 있으면 필수. */
    sourceUrl: z.string().url().nullable().default(null),
    /** 출처에서 확인한 날짜. 팩스번호가 있으면 필수(DB CHECK). */
    verifiedAt: DATE.nullable().default(null),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.claimFaxNumber !== null && (v.verifiedAt === null || v.sourceUrl === null))
      ctx.addIssue({ code: 'custom', message: '팩스번호는 출처(sourceUrl)·검증일(verifiedAt)과 함께만 둔다' });
    if (v.isVirtualFax && v.claimFaxNumber === null)
      ctx.addIssue({ code: 'custom', message: '가상팩스 표시는 팩스번호가 있을 때만' });
  });

export const SeedInsurerSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** ref.insurer.id(smallint). 한 번 정하면 바꾸지 않는다(청구·증권이 참조). */
    id: z.number().int().min(1).max(32767),
    /** 파일 이름과 같아야 한다: data/insurers/<code>.json */
    code: z.string().regex(/^[a-z0-9_]{2,30}$/, '소문자·숫자·_ 2~30자'),
    name: TEXT,
    shortName: TEXT,
    logoKey: TEXT.nullable().default(null),
    active: z.boolean().default(true),
    lines: z.array(SeedInsurerLineSchema).min(1),
  })
  .strict();

export const SEED_LAYOUT_KINDS = ['text', 'check', 'signature', 'digits'] as const;

/** 값 출처: field.<템플릿 필드 key> | party.<역할>.<항목>. 서명 칸은 party.<역할>.signature. */
export const SEED_LAYOUT_SOURCE = /^(field\.[a-z][a-z0-9_]*|party\.[a-z_]+\.[a-z][a-z0-9_]*)$/;

export const SeedLayoutItemSchema = z
  .object({
    source: z.string().regex(SEED_LAYOUT_SOURCE, 'field.<key> 또는 party.<role>.<attr>'),
    kind: z.enum(SEED_LAYOUT_KINDS),
    page: z.number().int().min(1),
    x: z.number().min(0),
    y: z.number().min(0),
    w: z.number().positive().optional(),
    size: z.number().positive().optional(),
    /** check: 이 값일 때 표시(라디오·체크박스 옵션 값) */
    value: TEXT.optional(),
    /** digits: 칸 수(주민번호·계좌번호 칸 나눔) */
    cells: z.number().int().min(1).max(30).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.kind === 'digits' && v.cells === undefined)
      ctx.addIssue({ code: 'custom', message: 'digits는 cells가 필요하다' });
    if (v.kind !== 'digits' && v.cells !== undefined) ctx.addIssue({ code: 'custom', message: 'cells는 digits에만' });
    if (v.kind === 'signature' && !/^party\.[a-z_]+\.signature$/.test(v.source))
      ctx.addIssue({ code: 'custom', message: '서명 칸은 party.<role>.signature' });
  });

export const SeedClaimFormLayoutSchema = z
  .object({
    schemaVersion: z.literal(1),
    templateLine: z.enum(INSURANCE_LINES),
    templateVersion: z.number().int().nonnegative(),
    /** 보험사 code. null = 범용(자체 서식) — 경로의 _generic 폴더 */
    insurer: z.string().nullable(),
    version: z.number().int().min(1),
    status: z.enum(['draft', 'published', 'retired']),
    /** 보험사 원본 양식(공개 서식). null = 자체 렌더 */
    basePdf: z
      .object({ key: TEXT, sha256: z.string().regex(/^[0-9a-f]{64}$/, '소문자 hex 64자') })
      .strict()
      .nullable(),
    fieldMap: z.array(SeedLayoutItemSchema),
  })
  .strict();

export type SeedInsurerLine = z.infer<typeof SeedInsurerLineSchema>;
export type SeedInsurer = z.infer<typeof SeedInsurerSchema>;
export type SeedLayoutItem = z.infer<typeof SeedLayoutItemSchema>;
export type SeedClaimFormLayout = z.infer<typeof SeedClaimFormLayoutSchema>;
