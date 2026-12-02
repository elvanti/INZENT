// data/ 시드 형식(E4·D-017, TASK-050). 보험사 마스터·업권별 접수 정보(→ ref.insurer·ref.insurer_line, 0006)와
// 보험사별 PDF 양식 배치(→ ref.claim_form_layout, 0007). 청구 템플릿 형식은 templates/dsl.ts(TemplateSchema)가 원천이다.
// DB CHECK와 같은 규칙을 먼저 여기서 막는다(시드 import 잡이 DB 오류로 중간에 멈추지 않게).
import { z } from 'zod';
import { PLANNER_CONSENT_TYPES } from '../consents/types.js';
import { INSURANCE_LINES } from '../templates/dsl.js';

// 형식만이 아니라 달력에 있는 날짜(2026-02-30·2026-99-99 거부)
const DATE = z.iso.date('YYYY-MM-DD(달력에 있는 날짜)');
const TEXT = z.string().trim().min(1);
/** 팩스번호: 숫자만 8~12자리(ref.insurer_line CHECK와 같음). */
export const SEED_FAX_NUMBER = /^[0-9]{8,12}$/;

/** 사용자 제공 원본 기록(저장소). faxSource 'user'의 sourceUrl·verifiedAt은 이 값으로 고정(D-052). */
export const SEED_USER_FAX_SOURCE_URL =
  'https://github.com/OSQTR/bozone/blob/main/info/2026-11-21_insurer-contacts-user.md';
export const SEED_USER_FAX_VERIFIED_AT = '2026-11-21';
/** 청구 팩스 방식: fixed 고정번호 | customer_issued 고객이 고객센터·웹에서 가상팩스 발급 | online_only 팩스 없음(온라인 청구만) | unknown */
export const SEED_FAX_MODES = ['fixed', 'customer_issued', 'online_only', 'unknown'] as const;
export const SEED_INSURER_KINDS = ['insurer', 'reinsurer', 'mutual_aid'] as const;

export const SeedInsurerLineSchema = z
  .object({
    line: z.enum(INSURANCE_LINES),
    claimFaxNumber: z.string().regex(SEED_FAX_NUMBER, '숫자만 8~12자리').nullable().default(null),
    /** 생략 시 번호가 있으면 fixed, 없으면 unknown. */
    claimFaxMode: z.enum(SEED_FAX_MODES).optional(),
    /** 번호 출처: official(공식 안내) | user(사용자 제공). 번호가 있으면 필수. */
    faxSource: z.enum(['official', 'user']).nullable().default(null),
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
    if ((v.claimFaxNumber !== null) !== (v.faxSource !== null))
      ctx.addIssue({ code: 'custom', message: 'faxSource는 팩스번호가 있을 때만, 있으면 필수' });
    if (
      v.faxSource === 'user' &&
      (v.sourceUrl !== SEED_USER_FAX_SOURCE_URL || v.verifiedAt !== SEED_USER_FAX_VERIFIED_AT)
    )
      ctx.addIssue({
        code: 'custom',
        message: "faxSource 'user'는 sourceUrl·verifiedAt이 사용자 원본 기록 값이어야 한다",
      });
    const mode = v.claimFaxMode ?? (v.claimFaxNumber !== null ? 'fixed' : 'unknown');
    if (mode === 'fixed' && v.claimFaxNumber === null)
      ctx.addIssue({ code: 'custom', message: "claimFaxMode 'fixed'는 claimFaxNumber가 필요하다" });
    if ((mode === 'customer_issued' || mode === 'online_only') && v.claimFaxNumber !== null)
      ctx.addIssue({ code: 'custom', message: `claimFaxMode '${mode}'는 claimFaxNumber가 null이어야 한다` });
    if (mode === 'unknown' && v.claimFaxNumber !== null)
      ctx.addIssue({ code: 'custom', message: "claimFaxNumber가 있으면 claimFaxMode는 'fixed'" });
  })
  .transform((v) => ({ ...v, claimFaxMode: v.claimFaxMode ?? (v.claimFaxNumber !== null ? 'fixed' : 'unknown') }));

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
    /** 고객센터 전화(숫자만 8~12자리). DB 컬럼 claim_fax_mode·call_center_phone(0021)으로 적재. */
    callCenterPhone: z.string().regex(SEED_FAX_NUMBER, '숫자만 8~12자리').nullable().default(null),
    kind: z.enum(SEED_INSURER_KINDS).default('insurer'),
    /** 합병된 보험사의 흡수 대상 code. 있으면 active=false. 존재 여부는 validateSeedFiles가 본다. */
    mergedInto: z
      .string()
      .regex(/^[a-z0-9_]{2,30}$/)
      .nullable()
      .default(null),
    lines: z.array(SeedInsurerLineSchema).min(1),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.mergedInto !== null && v.active)
      ctx.addIssue({ code: 'custom', message: 'mergedInto가 있으면 active=false' });
    if (v.mergedInto === v.code) ctx.addIssue({ code: 'custom', message: 'mergedInto가 자기 자신' });
  });

export const SEED_LAYOUT_KINDS = ['text', 'check', 'signature', 'digits'] as const;

/**
 * 값 출처: field.<템플릿 필드 key>[.year|.month|.day] | party.<역할>.<항목>. 서명 칸은 party.<역할>.signature.
 * 날짜 필드의 .year·.month·.day 는 "년 월 일"로 칸이 나뉜 양식용(치과치료확인서 초진일 등).
 * .yy 는 "20"이 인쇄된 칸의 뒤 두 자리, 시각 필드의 .hour 는 "시" 칸. claim.written_date 는 작성일(청구서를 만든 날, 2026-11-28).
 */
export const SEED_LAYOUT_SOURCE =
  /^(field\.[a-z][a-z0-9_]*(\.(year|month|day|yy|hour))?|claim\.written_date(\.(year|month|day|yy))?|claim\.accident_type|party\.[a-z_]+\.[a-z][a-z0-9_]*)$/;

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
    /** digits: 앞에서 건너뛸 숫자 수(주민번호 뒤 7칸·전화 가운데 4칸처럼 "-"로 나뉜 칸 묶음) */
    skip: z.number().int().min(1).max(30).optional(),
    /** text: 칸 폭(w)에서 줄바꿈해 최대 몇 줄까지(기본 1). y 는 첫 줄 기준선, 다음 줄은 글자 크기 1.25배씩 아래 */
    lines: z.number().int().min(2).max(4).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.lines !== undefined && (v.kind !== 'text' || v.w === undefined))
      ctx.addIssue({ code: 'custom', message: 'lines는 w 가 있는 text에만' });
    if (v.kind === 'digits' && v.cells === undefined)
      ctx.addIssue({ code: 'custom', message: 'digits는 cells가 필요하다' });
    if (v.kind !== 'digits' && v.cells !== undefined) ctx.addIssue({ code: 'custom', message: 'cells는 digits에만' });
    if (v.kind !== 'digits' && v.skip !== undefined) ctx.addIssue({ code: 'custom', message: 'skip은 digits에만' });
    if (v.kind === 'signature' && !/^party\.[a-z_]+\.signature$/.test(v.source))
      ctx.addIssue({ code: 'custom', message: '서명 칸은 party.<role>.signature' });
  });

/**
 * 반복 행(rows) 필드를 양식 표에 찍는 배치(치과 세부 치료 내역 등). 입력한 행을 match 에 맞는 것만 골라 rows(줄 기준선 y) 순서대로 채운다.
 * 넘치는 행은 이 표에 찍지 않는다(같은 source 의 다른 표·자체 서식). columns 의 key 는 rows 칸 key, 날짜 칸은 .year·.month·.day 로 나눌 수 있다.
 * check 칸은 그 칸 값이 value 일 때 표시(예: 줄마다 □발치 □임플란트).
 */
export const SeedLayoutTableSchema = z
  .object({
    source: z.string().regex(/^field\.[a-z][a-z0-9_]*$/, 'field.<rows 필드 key>'),
    kind: z.literal('table'),
    page: z.number().int().min(1),
    rows: z.array(z.number().min(0)).min(1).max(40),
    size: z.number().positive().optional(),
    match: z
      .object({ key: z.string().regex(/^[a-z][a-z0-9_]*$/), in: z.array(TEXT).min(1) })
      .strict()
      .optional(),
    columns: z
      .array(
        z
          .object({
            key: z.string().regex(/^[a-z][a-z0-9_]*(\.(year|month|day))?$/),
            x: z.number().min(0),
            /** 줄 기준선에서 위(+)·아래(-)로 옮김(한 칸이 두세 줄인 양식의 위·아래 상자) */
            dy: z.number().min(-40).max(40).optional(),
            w: z.number().positive().optional(),
            kind: z.enum(['text', 'check', 'digits']).default('text'),
            value: TEXT.optional(),
            /** digits: 칸 수(줄마다 치아번호·날짜를 상자에 한 자리씩, 간격 w/cells) */
            cells: z.number().int().min(1).max(30).optional(),
            /** 글자 칸: 폭(w)에서 줄바꿈해 최대 몇 줄까지(기본 1). 줄 기준선이 첫 줄, 다음 줄은 글자 크기 1.25배씩 아래 */
            lines: z.number().int().min(2).max(4).optional(),
            /** 글자 칸: 선택지 값 → 양식에 찍을 글자(예: 치료명 번호 crown → '5'). 없는 값은 fallbackKey 칸 또는 선택지 이름 */
            map: z.record(z.string(), TEXT).optional(),
            /** map 에 없는 값일 때 대신 찍을 같은 행의 칸(예: detail 세부 치료종류) */
            fallbackKey: z
              .string()
              .regex(/^[a-z][a-z0-9_]*$/)
              .optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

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
    fieldMap: z.array(z.union([SeedLayoutItemSchema, SeedLayoutTableSchema])),
  })
  .strict();

const SHA256_HEX = z.string().regex(/^[0-9a-f]{64}$/, '소문자 hex 64자');
const SLUG = z.string().regex(/^[a-z][a-z0-9_]*$/, '영문 소문자·숫자·_');

/**
 * 원본 양식 등록부·태그(→ ref.form_document·form_tag·form_document_tag, 0043). 파일 `claim-forms/documents.json` 하나.
 * PDF 는 양식 전용 R2 버킷(키 pdf/<sha256>)에 있고 저장소에는 없다. 배치의 basePdf.sha256 은 여기 있어야 한다.
 * 태그는 `<group>:<key>` 로 적는다(예: line:non_life, doc:claim_form).
 */
export const SeedFormDocumentsSchema = z
  .object({
    schemaVersion: z.literal(1),
    tags: z.array(z.object({ group: SLUG, key: z.string().regex(/^[a-z0-9][a-z0-9_]*$/), label: TEXT }).strict()),
    documents: z.array(
      z
        .object({
          sha256: SHA256_HEX,
          title: TEXT,
          /** 보험사 code. null = 공통 서식 */
          insurer: z.string().nullable(),
          bytes: z.number().int().positive(),
          /** 원래 파일 이름(사람이 로컬 사본을 찾는 용도) */
          file: TEXT,
          tags: z.array(z.string().regex(/^[a-z][a-z0-9_]*:[a-z0-9][a-z0-9_]*$/, '<group>:<key>')),
        })
        .strict(),
    ),
  })
  .strict();

/**
 * 설계사 약관류 문서(FN-070, → ref.consent_document, 0027). 파일 `legal/<consentType>/<version>.json`.
 * 본문은 문단 배열(줄바꿈으로 이어 붙인 문자열이 DB body_text, 그 sha256이 body_sha256). 한 번 넣은 버전은 바꿀 수 없다.
 */
export const SeedLegalDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    consentType: z.enum(PLANNER_CONSENT_TYPES),
    version: z.string().regex(/^v\d+$/, 'v<숫자>'),
    effectiveAt: z.iso.datetime({ offset: true }),
    /** 직전 버전 동의로 충족되지 않고 다시 동의받아야 하는 개정인가(첫 버전은 무관) */
    requiresReconsent: z.boolean().default(false),
    /** 법률 검토 전 초안. 초안에 받은 동의가 검토본에 이어지지 않게 다음 버전은 requiresReconsent가 필수다(검증) */
    draft: z.boolean().default(false),
    body: z.array(z.string()).min(1),
  })
  .strict();

/** 대외 표기 필수 문구(SPECS.md 대외 표기, decisions 키 분실 원칙). 서비스 이용약관 본문에 반드시 들어간다. */
export const LEGAL_REQUIRED_NOTICES = ['키 분실 시 민감정보 복구 불가', '웹 코드 공급망'] as const;

export type SeedLegalDocument = z.infer<typeof SeedLegalDocumentSchema>;
export type SeedInsurerLine = z.infer<typeof SeedInsurerLineSchema>;
export type SeedInsurer = z.infer<typeof SeedInsurerSchema>;
export type SeedLayoutItem = z.infer<typeof SeedLayoutItemSchema>;
export type SeedClaimFormLayout = z.infer<typeof SeedClaimFormLayoutSchema>;
export type SeedFormDocuments = z.infer<typeof SeedFormDocumentsSchema>;
