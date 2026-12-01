// 테스트 전용 쿼리 빌더 정의. 원천은 migrations. 앱 코드에서 import 금지(D-049 D6)
import {
  bigint,
  boolean,
  char,
  customType,
  date,
  inet,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** bytea ↔ Uint8Array. 바인딩은 bytea로 해야 한다(PGlite는 도메인 타입 파라미터에 Uint8Array를 텍스트로 보낸다). */
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => 'bytea' });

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

export const keyGeneration = app.table('key_generation', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  generation: integer('generation').notNull(),
  status: text('status', { enum: ['active', 'loss_pending', 'shredding', 'shredded'] }).notNull(),
  lossDeclaredAt: ts('loss_declared_at'),
  lossCooldownUntil: ts('loss_cooldown_until'),
  shreddedAt: ts('shredded_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const deviceKeyAlg = ['hpke-p256-sha256-aes256gcm', 'hpke-x25519-sha256-aes256gcm'] as const;

export const deviceKey = app.table('device_key', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  generation: integer('generation').notNull(),
  alg: text('alg', { enum: deviceKeyAlg }).notNull(),
  publicKey: bytea('public_key').notNull(),
  publicKeySha256: bytea('public_key_sha256').notNull(),
  platform: text('platform', { enum: ['browser', 'pwa', 'ios_webview', 'android_webview'] }).notNull(),
  label: text('label'),
  status: text('status', { enum: ['pending', 'active', 'revoked'] }).notNull(),
  approvedByDeviceId: uuid('approved_by_device_id'),
  approvedAt: ts('approved_at'),
  storagePersisted: boolean('storage_persisted'),
  lastSeenAt: ts('last_seen_at'),
  revokedAt: ts('revoked_at'),
  revokeReason: text('revoke_reason', {
    enum: ['user_revoked', 'lost', 'storage_cleared', 'generation_shred', 'admin_suspend'],
  }),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const dataKey = app.table('data_key', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  // 테넌트 키(0030)는 소유자·세대가 없고 server 가 만든다. wrapped_kek 은 bz_app 이 읽지 못해 정의에서 뺀다
  ownerUserId: uuid('owner_user_id'),
  generation: integer('generation'),
  status: text('status', { enum: ['active', 'retiring', 'retired', 'shredded'] }).notNull(),
  createdBy: text('created_by', { enum: ['planner_device', 'customer_link', 'assistant_device', 'server'] }).notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  shreddedAt: ts('shredded_at'),
});

// ───────── M3 customers (0005). 암호문 열(rrn_enc·medical_note_enc·account_enc)은 bz_app SELECT 불가라 정의에서 뺀다 ─────────
export const filePurpose = app.enum('file_purpose', [
  'claim_attachment',
  'claim_document',
  'policy_certificate',
  'consent_evidence',
  'id_card',
  'signature_image',
  'excel_import',
  'thumbnail',
]);

export const fileObject = app.table('file_object', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  ownerUserId: uuid('owner_user_id').notNull(),
  purpose: filePurpose('purpose').notNull(),
  storageKey: text('storage_key').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  cipherBytes: bigint('cipher_bytes', { mode: 'number' }).notNull(),
  dataKeyId: uuid('data_key_id').notNull(),
  encFormat: smallint('enc_format').notNull(),
  sha256Cipher: bytea('sha256_cipher').notNull(),
  pageCount: smallint('page_count'),
  retentionUntil: date('retention_until'),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
  purgedAt: ts('purged_at'),
});

export const customer = app.table('customer', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  ownerUserId: uuid('owner_user_id').notNull(),
  createdByUserId: uuid('created_by_user_id').notNull(),
  customerType: text('customer_type').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  birthDate: date('birth_date'),
  gender: char('gender', { length: 1, enum: ['M', 'F'] }),
  rrnFront6: char('rrn_front6', { length: 6 }),
  rrnBack1: char('rrn_back1', { length: 1 }),
  jobCode: text('job_code'),
  jobText: text('job_text'),
  workplaceName: text('workplace_name'),
  homeAddress: text('home_address'),
  homeAddressDetail: text('home_address_detail'),
  officeAddress: text('office_address'),
  officeAddressDetail: text('office_address_detail'),
  isDriver: boolean('is_driver'),
  memo: text('memo'),
  createdVia: text('created_via', { enum: ['manual', 'excel', 'untact_link', 'ocr'] }).notNull(),
  version: integer('version').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const customerRelation = app.table('customer_relation', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  relatedCustomerId: uuid('related_customer_id').notNull(),
  relationCode: text('relation_code').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const customerBankAccount = app.table('customer_bank_account', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  bankCode: text('bank_code').notNull(),
  label: text('label'),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const consentRecord = app.table('consent_record', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  consentDocumentId: uuid('consent_document_id').notNull(),
  granted: boolean('granted').notNull(),
  method: text('method', { enum: ['in_person_signature', 'untact_link', 'paper_upload'] }).notNull(),
  signatureId: uuid('signature_id'),
  evidenceFileId: uuid('evidence_file_id'),
  collectedByUserId: uuid('collected_by_user_id').notNull(),
  grantedAt: ts('granted_at').notNull(),
  expiresAt: ts('expires_at'),
  revokedAt: ts('revoked_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const excelImportJob = app.table('excel_import_job', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  userId: uuid('user_id').notNull(),
  fileId: uuid('file_id').notNull(),
  status: text('status', { enum: ['queued', 'validating', 'ready', 'importing', 'done', 'failed'] }).notNull(),
  rowTotal: integer('row_total'),
  rowOk: integer('row_ok'),
  rowError: integer('row_error'),
  /** [{row, code}] 행 번호·오류 코드만. 개인정보 금지. */
  report: jsonb('report').$type<{ row: number; code: string }[]>().notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
});

// ───────── M4 (0006) ─────────
export const insuranceLine = app.enum('insurance_line', ['non_life', 'life', 'pet', 'liability', 'dental', 'mutual', 'other']);

export const policy = app.table('policy', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  insurerId: smallint('insurer_id'),
  line: insuranceLine('line'),
  productName: text('product_name').notNull(),
  policyNumber: text('policy_number'),
  contractorCustomerId: uuid('contractor_customer_id'),
  contractorName: text('contractor_name'),
  insuredCustomerId: uuid('insured_customer_id'),
  insuredName: text('insured_name'),
  /** D-033: 월 보험료로 가정(UI 라벨 "월 보험료"). 납입 주기는 N40 대기 */
  premiumKrw: bigint('premium_krw', { mode: 'number' }),
  contractDate: date('contract_date'),
  endTermCode: text('end_term_code'),
  endTermText: text('end_term_text'),
  paymentTermCode: text('payment_term_code'),
  paymentTermText: text('payment_term_text'),
  certificateFileId: uuid('certificate_file_id'),
  version: integer('version').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

// ───────── M5 (0007). values_enc·account_enc·rrn_enc·id_card_enc·stroke_enc·token_hash는 bz_app SELECT 불가라 뺀다 ─────────
export const claimStatus = app.enum('claim_status', [
  'draft',
  'awaiting_signature',
  'signed',
  'document_ready',
  'sending',
  'sent',
  'partially_failed',
  'failed',
  'canceled',
]);
export const targetStatus = app.enum('target_status', [
  'pending',
  'document_ready',
  'queued',
  'sending',
  'delivered',
  'failed',
  'canceled',
]);
export const sigreqStatus = app.enum('sigreq_status', [
  'pending',
  'opened',
  'submitted',
  'expired',
  'revoked',
  'locked',
]);
export const partyRole = app.enum('party_role', [
  'insured',
  'guardian_father',
  'guardian_mother',
  'contractor',
  'beneficiary',
  'reward_recipient',
  'claimant',
  'account_holder',
  'vet',
]);

export const claim = app.table('claim', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  ownerUserId: uuid('owner_user_id').notNull(),
  createdByUserId: uuid('created_by_user_id').notNull(),
  claimNo: bigint('claim_no', { mode: 'number' }).notNull(),
  line: insuranceLine('line').notNull(),
  templateId: uuid('template_id').notNull(),
  status: claimStatus('status').notNull(),
  signMode: text('sign_mode', { enum: ['in_person', 'untact'] }).notNull(),
  source: text('source', { enum: ['planner', 'reclaim', 'untact_link', 'webzine'] }).notNull(),
  reclaimOfId: uuid('reclaim_of_id'),
  insuredCustomerId: uuid('insured_customer_id'),
  insuredName: text('insured_name').notNull(),
  accidentType: text('accident_type', { enum: ['disease', 'injury', 'traffic'] }),
  accidentDate: date('accident_date'),
  values: jsonb('values').$type<Record<string, unknown>>().notNull(),
  paymentType: text('payment_type', { enum: ['existing', 'general', 'auto_transfer'] }),
  bankCode: text('bank_code'),
  noticeRecipient: text('notice_recipient', { enum: ['insured', 'contractor', 'beneficiary', 'agent'] }),
  commitmentHash: bytea('commitment_hash'),
  memo: text('memo'),
  paidAmountKrw: bigint('paid_amount_krw', { mode: 'number' }),
  paidAt: date('paid_at'),
  submittedAt: ts('submitted_at'),
  completedAt: ts('completed_at'),
  retentionUntil: date('retention_until'),
  version: integer('version').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const claimParty = app.table('claim_party', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  role: partyRole('role').notNull(),
  sameAsRole: partyRole('same_as_role'),
  customerId: uuid('customer_id'),
  name: text('name'),
  rrnFront6: char('rrn_front6', { length: 6 }),
  rrnBack1: char('rrn_back1', { length: 1 }),
  phone: text('phone'),
  jobCode: text('job_code'),
  jobText: text('job_text'),
  workplace: text('workplace'),
  address: text('address'),
  relationCode: text('relation_code'),
  idCardType: text('id_card_type', { enum: ['resident_card', 'driver_license'] }),
  extra: jsonb('extra').$type<Record<string, unknown>>().notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const claimTarget = app.table('claim_target', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  seq: smallint('seq').notNull(),
  insurerId: smallint('insurer_id').notNull(),
  formLayoutId: uuid('form_layout_id'),
  faxNumberSnapshot: text('fax_number_snapshot'),
  isGroupInsurance: boolean('is_group_insurance').notNull(),
  status: targetStatus('status').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const claimAttachment = app.table('claim_attachment', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  fileId: uuid('file_id').notNull(),
  kind: text('kind', { enum: ['document', 'fax_memo', 'id_card'] }).notNull(),
  pageOrder: integer('page_order').notNull(),
  imageMode: text('image_mode', { enum: ['original', 'scan'] }).notNull(),
  pageCount: smallint('page_count').notNull(),
  uploadedBy: text('uploaded_by', { enum: ['planner', 'customer'] }).notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const signatureRequest = app.table('signature_request', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  roles: partyRole('roles').array().notNull(),
  secondFactor: text('second_factor').notNull(),
  attempts: smallint('attempts').notNull(),
  maxAttempts: smallint('max_attempts').notNull(),
  verifiedAt: ts('verified_at'),
  status: sigreqStatus('status').notNull(),
  recipientPhoneLast4: char('recipient_phone_last4', { length: 4 }),
  sentCount: smallint('sent_count').notNull(),
  lastSentAt: ts('last_sent_at'),
  expiresAt: ts('expires_at').notNull(),
  openedAt: ts('opened_at'),
  submittedAt: ts('submitted_at'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const signature = app.table('signature', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  partyRole: partyRole('party_role').notNull(),
  signerName: text('signer_name').notNull(),
  method: text('method', { enum: ['in_person', 'untact'] }).notNull(),
  signatureRequestId: uuid('signature_request_id'),
  imageFileId: uuid('image_file_id').notNull(),
  previewSha256: bytea('preview_sha256').notNull(),
  commitmentSha256: bytea('commitment_sha256'),
  consentDocumentIds: uuid('consent_document_ids').array().notNull(),
  ip: inet('ip'),
  userAgent: text('user_agent'),
  device: jsonb('device').$type<Record<string, unknown>>().notNull(),
  signedAt: ts('signed_at').notNull(),
  invalidatedAt: ts('invalidated_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const claimStatusHistory = app.table('claim_status_history', {
  id: bigint('id', { mode: 'number' }).primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  fromStatus: claimStatus('from_status'),
  toStatus: claimStatus('to_status').notNull(),
  actorUserId: uuid('actor_user_id'),
  dbRole: text('db_role').notNull(),
  reason: text('reason'),
  at: ts('at').notNull().defaultNow(),
});

// ───────── M6 (0008) ─────────
export const claimDocument = app.table('claim_document', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  claimTargetId: uuid('claim_target_id').notNull(),
  kind: text('kind', { enum: ['fax_bundle', 'claim_form', 'consent', 'delegation'] }).notNull(),
  fileId: uuid('file_id').notNull(),
  formLayoutId: uuid('form_layout_id'),
  pageCount: smallint('page_count').notNull(),
  /** 평문 PDF 해시(전송본 동일성 증빙) */
  pdfSha256: bytea('pdf_sha256').notNull(),
  commitmentVerified: boolean('commitment_verified'),
  generatedByUserId: uuid('generated_by_user_id').notNull(),
  generatedAt: ts('generated_at').notNull().defaultNow(),
  supersededBy: uuid('superseded_by'),
  invalidatedAt: ts('invalidated_at'),
});

// ───────── M8 (0009) ─────────
export const usageKind = app.enum('usage_kind', ['fax_page', 'sms', 'lms', 'alimtalk', 'storage_gb_day', 'ocr_page']);

/** pg_billing_key_ref(PG 측 참조)는 bz_app SELECT 불가라 뺀다. */
export const subscription = app.table('subscription', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  planId: text('plan_id').notNull(),
  status: text('status', { enum: ['trialing', 'active', 'past_due', 'canceled'] }).notNull(),
  currentPeriodStart: date('current_period_start').notNull(),
  currentPeriodEnd: date('current_period_end').notNull(),
  cancelAt: date('cancel_at'),
  contractNo: text('contract_no'),
  limitsOverride: jsonb('limits_override').$type<Record<string, unknown>>().notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const usageRecord = app.table('usage_record', {
  id: bigint('id', { mode: 'number' }).primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  kind: usageKind('kind').notNull(),
  /** numeric(12,3): 문자열로 받는다(정밀도 보존) */
  qty: numeric('qty', { precision: 12, scale: 3 }).notNull(),
  unitCostKrw: numeric('unit_cost_krw', { precision: 10, scale: 2 }),
  refType: text('ref_type'),
  refId: uuid('ref_id'),
  period: date('period').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  occurredAt: ts('occurred_at').notNull().defaultNow(),
});

export const invoice = app.table('invoice', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  period: date('period').notNull(),
  lines: jsonb('lines').$type<unknown[]>().notNull(),
  subtotalKrw: bigint('subtotal_krw', { mode: 'number' }).notNull(),
  vatKrw: bigint('vat_krw', { mode: 'number' }).notNull(),
  totalKrw: bigint('total_krw', { mode: 'number' }).notNull(),
  status: text('status', { enum: ['draft', 'issued', 'paid', 'void'] }).notNull(),
  pgPaymentRef: text('pg_payment_ref'),
  issuedAt: ts('issued_at'),
  paidAt: ts('paid_at'),
});
