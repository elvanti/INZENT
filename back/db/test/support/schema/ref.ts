// 테스트 전용 쿼리 빌더 정의. 원천은 migrations. 앱 코드에서 import 금지(D-049 D6)
import {
  boolean,
  date,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, insuranceLine } from './app';

/** ref: 플랫폼 마스터·코드(테넌트 무관). DDL 원천은 migrations/*.sql — 이 파일은 쿼리용 정의만이다. */
export const ref = pgSchema('ref');

export const kmsKeyVersion = ref.table('kms_key_version', {
  id: smallint('id').primaryKey(),
  purpose: text('purpose', { enum: ['pepper_hmac', 'backup_symmetric', 'totp_secret', 'tenant_kek'] }).notNull(),
  kmsKeyArn: text('kms_key_arn').notNull(),
  status: text('status', { enum: ['active', 'retiring', 'retired'] }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const encFieldType = ref.table('enc_field_type', {
  id: smallint('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description'),
});

export const featureFlag = ref.table('feature_flag', {
  key: text('key').primaryKey(),
  defaultEnabled: boolean('default_enabled').notNull(),
  description: text('description'),
});

// ───────── M3 (0005) ─────────
export const codeGroup = ref.table('code_group', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
});

export const code = ref.table(
  'code',
  {
    groupCode: text('group_code').notNull(),
    code: text('code').notNull(),
    label: text('label').notNull(),
    parentCode: text('parent_code'),
    sortOrder: smallint('sort_order').notNull(),
    active: boolean('active').notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupCode, t.code] })],
);

export const codeMap = ref.table(
  'code_map',
  {
    fromGroup: text('from_group').notNull(),
    fromCode: text('from_code').notNull(),
    toGroup: text('to_group').notNull(),
    toCode: text('to_code'),
  },
  (t) => [primaryKey({ columns: [t.fromGroup, t.fromCode, t.toGroup] })],
);

export const consentType = [
  'collect_use',
  'unique_id',
  'sensitive',
  'third_party',
  'claim_delegation',
  'planner_terms',
  'privacy_policy',
  'processing_entrustment',
] as const;

export const consentDocument = ref.table('consent_document', {
  id: uuid('id').primaryKey().defaultRandom(),
  consentType: text('consent_type', { enum: consentType }).notNull(),
  version: text('version').notNull(),
  bodySha256: bytea('body_sha256').notNull(),
  bodyObjectKey: text('body_object_key').notNull(),
  requiresReconsent: boolean('requires_reconsent').notNull(),
  effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull(),
  retiredAt: timestamp('retired_at', { withTimezone: true }),
});

// ───────── M4 (0006) ─────────
export const insurer = ref.table('insurer', {
  id: smallint('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  logoKey: text('logo_key'),
  active: boolean('active').notNull(),
});

export const insurerLine = ref.table(
  'insurer_line',
  {
    insurerId: smallint('insurer_id').notNull(),
    line: insuranceLine('line').notNull(),
    claimFaxNumber: text('claim_fax_number'),
    isVirtualFax: boolean('is_virtual_fax').notNull(),
    faxUnsupportedSince: date('fax_unsupported_since'),
    supportsGroupInsurance: boolean('supports_group_insurance').notNull(),
    claimLimitNote: text('claim_limit_note'),
    sourceUrl: text('source_url'),
    verifiedAt: date('verified_at'),
    claimFaxMode: text('claim_fax_mode').notNull(),
    callCenterPhone: text('call_center_phone'),
  },
  (t) => [primaryKey({ columns: [t.insurerId, t.line] })],
);

// ───────── M5 (0007) ─────────
export const claimTemplate = ref.table('claim_template', {
  id: uuid('id').primaryKey().defaultRandom(),
  line: insuranceLine('line').notNull(),
  version: integer('version').notNull(),
  status: text('status', { enum: ['draft', 'published', 'retired'] }).notNull(),
  schema: jsonb('schema').$type<Record<string, unknown>>().notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
});

export const claimFormLayout = ref.table('claim_form_layout', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id').notNull(),
  insurerId: smallint('insurer_id'),
  version: integer('version').notNull(),
  basePdfKey: text('base_pdf_key'),
  basePdfSha256: bytea('base_pdf_sha256'),
  fieldMap: jsonb('field_map').$type<unknown[]>().notNull(),
  status: text('status', { enum: ['draft', 'published', 'retired'] }).notNull(),
});

// ───────── M8 (0009) ─────────
export const plan = ref.table('plan', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  billingKind: text('billing_kind', { enum: ['monthly_subscription', 'solution_contract'] }).notNull(),
  monthlyPriceKrw: integer('monthly_price_krw'),
  /** [N6 잔여] 비면 무제한(D-034) */
  included: jsonb('included').$type<Record<string, number>>().notNull(),
  overagePriceKrw: jsonb('overage_price_krw').$type<Record<string, number>>().notNull(),
  seatLimit: smallint('seat_limit'),
  active: boolean('active').notNull(),
});
