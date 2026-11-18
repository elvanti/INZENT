import { boolean, pgSchema, smallint, text, timestamp } from 'drizzle-orm/pg-core';

/** ref: 플랫폼 마스터·코드(테넌트 무관). DDL 원천은 migrations/*.sql — 이 파일은 쿼리용 정의만이다. */
export const ref = pgSchema('ref');

export const kmsKeyVersion = ref.table('kms_key_version', {
  id: smallint('id').primaryKey(),
  purpose: text('purpose', { enum: ['pepper_hmac', 'backup_symmetric', 'totp_secret'] }).notNull(),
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
