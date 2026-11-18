import { boolean, inet, pgSchema, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * app: 테넌트·도메인 (쿼리용 정의. DDL 원천은 migrations/*.sql).
 * 비밀 열(password_hash·token_hash·secret_kms_enc·code_hash 등)은 bz_app SELECT 권한이 없으므로 **정의에서 뺀다** —
 * 그래야 select()가 권한 오류 없이 돈다. 비밀 열은 DEFINER 함수(TASK-015)로만 다룬다.
 */
export const app = pgSchema('app');

const ts = (name: string) => timestamp(name, { withTimezone: true });
export const tenantRole = app.enum('tenant_role', ['owner', 'admin', 'planner', 'assistant']);

export const tenant = app.table('tenant', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind', { enum: ['solo', 'org'] }).notNull(),
  name: text('name').notNull(),
  status: text('status', { enum: ['active', 'suspended', 'closing', 'closed'] }).notNull(),
  escrowEnabled: boolean('escrow_enabled').notNull(),
  escrowQuorum: smallint('escrow_quorum').notNull(),
  closingRequestedAt: ts('closing_requested_at'),
  purgeAfter: ts('purge_after'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const appUser = app.table('app_user', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  emailVerifiedAt: ts('email_verified_at'),
  name: text('name').notNull(),
  phone: text('phone'),
  company: text('company'),
  dept: text('dept'),
  duty: text('duty'),
  status: text('status', { enum: ['active', 'locked', 'deleted'] }).notNull(),
  keySetupDoneAt: ts('key_setup_done_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const membership = app.table('membership', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  userId: uuid('user_id').notNull(),
  role: tenantRole('role').notNull(),
  status: text('status', { enum: ['invited', 'active', 'suspended', 'left'] }).notNull(),
  invitedBy: uuid('invited_by'),
  joinedAt: ts('joined_at'),
  leftAt: ts('left_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const assistantAssignment = app.table(
  'assistant_assignment',
  {
    tenantId: uuid('tenant_id').notNull(),
    assistantUserId: uuid('assistant_user_id').notNull(),
    plannerUserId: uuid('planner_user_id').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    revokedAt: ts('revoked_at'),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.assistantUserId, t.plannerUserId] })],
);

/** token_hash 제외(INSERT는 sql로). */
export const invitation = app.table('invitation', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  email: text('email').notNull(),
  role: tenantRole('role').notNull(),
  expiresAt: ts('expires_at').notNull(),
  acceptedAt: ts('accepted_at'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const supportAccessGrant = app.table('support_access_grant', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  staffUserId: uuid('staff_user_id').notNull(),
  approvedBy: uuid('approved_by').notNull(),
  reason: text('reason').notNull(),
  startsAt: ts('starts_at').notNull(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
});

export const authSession = app.table('auth_session', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  activeTenantId: uuid('active_tenant_id'),
  deviceKeyId: uuid('device_key_id'),
  mfaVerifiedAt: ts('mfa_verified_at'),
  mfaMethod: text('mfa_method', { enum: ['totp', 'recovery_code'] }),
  ip: inet('ip'),
  userAgent: text('user_agent'),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
  revokeReason: text('revoke_reason', {
    enum: ['logout', 'password_reset', 'refresh_reuse', 'device_revoked', 'key_loss', 'admin'],
  }),
});

export const tenantFeatureFlag = app.table(
  'tenant_feature_flag',
  {
    tenantId: uuid('tenant_id').notNull(),
    key: text('key').notNull(),
    enabled: boolean('enabled').notNull(),
    changedBy: uuid('changed_by'),
    changedAt: ts('changed_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.key] })],
);
