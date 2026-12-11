import { describe, expect, it } from 'vitest';
import {
  ACCIDENT_TYPES,
  CLAIM_STATUSES,
  CUSTOMER_TYPES,
  DELIVERY_CHANNELS,
  FAX_STATUSES,
  FILE_PURPOSES,
  GUARDIAN_MODES,
  PARTY_ROLES,
  PAYMENT_TYPES,
  PLAINTEXT_RECIPIENTS,
  SIGREQ_STATUSES,
  TARGET_STATUSES,
  USAGE_KINDS,
  PERMISSIONS,
  PLATFORM_ROLES,
  TENANT_ROLES,
  claimStatusSchema,
  deliveryCapabilitiesSchema,
  deliveryChannelSchema,
  tenantRoleSchema,
} from '../src/index.js';
import { FakeDeliveryPort, FakeMailer, FakeObjectStore } from '../src/fakes/index.js';

describe('zod 스키마', () => {
  it('정의된 코드값은 통과, 그 외는 거부', () => {
    expect(claimStatusSchema.parse('document_ready')).toBe('document_ready');
    expect(claimStatusSchema.safeParse('DRAFT').success).toBe(false);
    expect(tenantRoleSchema.safeParse('operator').success).toBe(false);
    expect(deliveryChannelSchema.safeParse('fax').success).toBe(false);
  });
  it('capabilities 는 필드 누락·잘못된 값을 거부', () => {
    const ok = { automaticStatus: true, cancel: 'none', plaintextRecipient: 'vendor', requiresHuman: false };
    expect(deliveryCapabilitiesSchema.safeParse(ok).success).toBe(true);
    expect(deliveryCapabilitiesSchema.safeParse({ ...ok, cancel: 'always' }).success).toBe(false);
    expect(deliveryCapabilitiesSchema.safeParse({ automaticStatus: true }).success).toBe(false);
  });
});

// 기대값은 코드가 아니라 문서에서 옮겼다("enum 은 추가만" 방어: 값이 바뀌면 이 테스트가 깨진다).
describe('enum 값 고정 (plan/schema.md §3-0·§6, plan/extensibility.md §5-1, scope-draft S02)', () => {
  it('schema §3-0 상태·구분 enum', () => {
    expect(TENANT_ROLES).toEqual(['owner', 'admin', 'team_lead', 'planner', 'assistant']); // 팀장 0056
    expect(CLAIM_STATUSES).toEqual([
      'draft', 'awaiting_signature', 'signed', 'document_ready', 'sending', 'sent', 'partially_failed', 'failed', 'canceled',
    ]);
    expect(TARGET_STATUSES).toEqual(['pending', 'document_ready', 'queued', 'sending', 'delivered', 'failed', 'canceled']);
    expect(FAX_STATUSES).toEqual([
      'queued', 'submitting', 'submitted', 'sending', 'delivered', 'failed', 'cancel_requested', 'canceled',
    ]);
    expect(SIGREQ_STATUSES).toEqual(['pending', 'opened', 'submitted', 'expired', 'revoked', 'locked']);
    expect(PARTY_ROLES).toEqual([
      'insured', 'guardian_father', 'guardian_mother', 'contractor', 'beneficiary', 'reward_recipient', 'claimant',
      'account_holder', 'vet',
    ]);
    expect(FILE_PURPOSES).toEqual([
      'claim_attachment', 'claim_document', 'policy_certificate', 'consent_evidence', 'id_card', 'signature_image',
      'excel_import', 'thumbnail',
    ]);
    expect(USAGE_KINDS).toEqual(['fax_page', 'sms', 'lms', 'alimtalk', 'storage_gb_day', 'ocr_page']);
  });
  it('schema §6 영문 키 코드', () => {
    expect(CUSTOMER_TYPES).toEqual(['managed', 'prospect']);
    expect(GUARDIAN_MODES).toEqual(['joint', 'single']);
    expect(ACCIDENT_TYPES).toEqual(['disease', 'injury', 'traffic']);
    expect(PAYMENT_TYPES).toEqual(['existing', 'general', 'auto_transfer']);
  });
  it('extensibility §5-1 전달 채널·평문 수신자, scope-draft S02 플랫폼 역할, 권한 이름', () => {
    expect(DELIVERY_CHANNELS).toEqual(['fax_api', 'manual_agent', 'self_manual', 'email', 'insurer_portal']);
    expect(PLAINTEXT_RECIPIENTS).toEqual(['vendor', 'agent', 'planner', 'insurer', 'customer']);
    expect(PLATFORM_ROLES).toEqual(['operator', 'support']);
    expect(PERMISSIONS).toEqual({ claimSend: 'claim.send' });
  });
});

describe('상수 일관성', () => {
  const unique = (a: readonly string[]) => new Set(a).size === a.length;
  it('중복이 없고 역할 집합이 겹치지 않는다', () => {
    expect(unique(TENANT_ROLES)).toBe(true);
    expect(unique(CLAIM_STATUSES)).toBe(true);
    expect(unique(DELIVERY_CHANNELS)).toBe(true);
    expect(TENANT_ROLES.filter((r) => (PLATFORM_ROLES as readonly string[]).includes(r))).toEqual([]);
  });
  it('권한 이름은 소문자 점 표기이고 중복이 없다', () => {
    const names = Object.values(PERMISSIONS);
    expect(unique(names)).toBe(true);
    for (const n of names) expect(n).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });
});

describe('Fake 포트', () => {
  it('DeliveryPort: handOff 호출을 기록하고 ref 를 반환', async () => {
    const p = new FakeDeliveryPort();
    const input = { transmissionId: 't1', target: { address: '02-000-0000' }, document: { claimDocumentId: 'd1' } };
    expect(await p.handOff(input)).toEqual({ ref: 'fake-1' });
    expect(p.handOffCalls).toEqual([input]);
    expect(deliveryCapabilitiesSchema.safeParse(p.capabilities()).success).toBe(true);
    expect(await p.getStatus?.()).toEqual({ status: 'delivered' });
    expect(await p.cancel('fake-1')).toBe('canceled');
    expect(p.cancelCalls).toEqual(['fake-1']);
  });
  it('DeliveryPort: cancel=none 이면 not_cancelable', async () => {
    const p = new FakeDeliveryPort('manual_agent', {
      automaticStatus: false,
      cancel: 'none',
      plaintextRecipient: 'agent',
      requiresHuman: true,
    });
    expect(await p.cancel('x')).toBe('not_cancelable');
    // §5-1: getStatus 는 automaticStatus=true 채널만
    expect(p.getStatus).toBeUndefined();
  });
  it('ObjectStore: put/get/exists/delete, 복사본 저장', async () => {
    const s = new FakeObjectStore();
    const body = new Uint8Array([1, 2, 3]);
    await s.put('k', body);
    body[0] = 9;
    expect(await s.get('k')).toEqual(new Uint8Array([1, 2, 3]));
    expect(await s.exists('k')).toBe(true);
    await s.delete('k');
    expect(await s.get('k')).toBeNull();
    expect(await s.exists('k')).toBe(false);
  });
  it('Mailer: 발송 내용을 기록하고 messageId 반환', async () => {
    const m = new FakeMailer();
    const msg = { to: 'a@example.com', subject: 's', text: 't' };
    expect(await m.send(msg)).toEqual({ messageId: 'fake-mail-1' });
    expect(m.sent).toEqual([msg]);
  });
});
