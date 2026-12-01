// 코드값. DB enum 원문과 같은 값만 둔다. 근거는 각 상수 위 주석.
// 한글 관측 원문 목록(job_customer 등)은 값 표기(영문 키 여부)가 미정이라 넣지 않았다.

// plan/schema.md §3-0 / §5-1
export const CLAIM_STATUSES = [
  'draft',
  'awaiting_signature',
  'signed',
  'document_ready',
  'sending',
  'sent',
  'partially_failed',
  'failed',
  'canceled',
] as const;
// plan/schema.md §3-0 / §5-2
export const TARGET_STATUSES = [
  'pending',
  'document_ready',
  'queued',
  'sending',
  'delivered',
  'failed',
  'canceled',
] as const;
export const FAX_STATUSES = [
  'queued',
  'submitting',
  'submitted',
  'sending',
  'delivered',
  'failed',
  'cancel_requested',
  'canceled',
] as const;
export const SIGREQ_STATUSES = ['pending', 'opened', 'submitted', 'expired', 'revoked', 'locked'] as const;
// plan/schema.md §3-0
export const PARTY_ROLES = [
  'insured',
  'guardian_father',
  'guardian_mother',
  'contractor',
  'beneficiary',
  'reward_recipient',
  'claimant',
  'account_holder',
  'vet',
] as const;
export const FILE_PURPOSES = [
  'claim_attachment',
  'claim_document',
  'policy_certificate',
  'consent_evidence',
  'id_card',
  'signature_image',
  'excel_import',
  'thumbnail',
] as const;
export const USAGE_KINDS = ['fax_page', 'sms', 'lms', 'alimtalk', 'storage_gb_day', 'ocr_page'] as const;
// plan/schema.md §6 (영문 키가 명시된 코드 그룹만)
export const CUSTOMER_TYPES = ['managed', 'prospect'] as const;
export const GUARDIAN_MODES = ['joint', 'single'] as const;
export const ACCIDENT_TYPES = ['disease', 'injury', 'traffic'] as const;
export const PAYMENT_TYPES = ['existing', 'general', 'auto_transfer'] as const;
// plan/extensibility.md §5-1
export const DELIVERY_CHANNELS = ['fax_api', 'manual_agent', 'self_manual', 'email', 'insurer_portal'] as const;
export const PLAINTEXT_RECIPIENTS = ['vendor', 'agent', 'planner', 'insurer', 'customer'] as const;
