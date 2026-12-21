// 감사 기록(TASK-017). 기록은 audit.append(해시 체인, DEFINER) 하나로만, 그 일을 한 같은 트랜잭션 안에서 한다
// (일이 롤백되면 기록도 사라지고, 기록이 실패하면 일도 실패). 실패 시도(로그인 실패 등)는 별도 트랜잭션으로 남긴다.
// meta에는 개인정보를 넣지 않는다 — 허용 키 목록 밖이면 기록 전에 막는다.
import { checkAuditMetaKeys, type AuditJson } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import type { Tx } from './db.js';

export type AuditAction =
  | 'login'
  | 'login_failed'
  | 'mfa_recovery_used'
  | 'refresh_reuse_detected'
  | 'password_reset_request'
  | 'password_reset'
  | 'totp_enroll'
  | 'step_up'
  | 'step_up_failed'
  | 'role_change'
  | 'member_invite'
  | 'delete'
  | 'device_register'
  | 'device_enroll_request'
  | 'device_approve'
  | 'device_rewrap_done'
  | 'device_revoke'
  // 기기 분실 선언(0076)
  | 'key_loss_request'
  | 'key_loss_declare'
  | 'key_loss_cancel'
  | 'key_shred'
  | 'key_setup'
  | 'sensitive_fetch'
  | 'sensitive_full_view'
  | 'download'
  // 청구내역 엑셀(가린 표, 0004 코드)
  | 'export'
  | 'doc_upload'
  | 'sigreq_create'
  | 'unclaimed_create'
  | 'unclaimed_revoke'
  | 'delivery_record'
  | 'fax_setting'
  | 'support_access'
  // 조직·팀(0057)
  | 'join_request'
  | 'join_approve'
  | 'join_reject'
  | 'join_code_rotate'
  | 'team_change'
  | 'team_lead_appoint'
  | 'member_place'
  | 'officer_change'
  // 소셜 로그인 연동(0089)
  | 'oauth_link'
  | 'oauth_unlink';

/** meta 허용 키. 값도 코드·역할 이름·행 id 같은 비개인정보만 넣는다(slot·slot_id·new_file_id: FN-057 파일 재입력 닫기). */
const AUDIT_META_KEYS = [
  'reason',
  'method',
  'role',
  'from_role',
  'to_role',
  'outcome',
  'slot',
  'slot_id',
  'new_file_id',
  // 전체값 열람(K7)의 항목 종류 이름(rrn·medical_note 등, 값 없음)
  'fields',
] as const;

export interface AuditEvent {
  action: AuditAction;
  tenantId?: string | null;
  actorType?: 'user' | 'system';
  actorId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  meta?: Record<string, string>;
}

export async function audit(tx: Tx, req: FastifyRequest, e: AuditEvent): Promise<void> {
  const meta = (e.meta ?? {}) as { [k: string]: AuditJson };
  const bad = checkAuditMetaKeys(meta, AUDIT_META_KEYS);
  if (bad.length) throw new Error(`audit meta keys not allowed: ${bad.join(',')}`);
  await tx.execute(sql`select audit.append(${e.tenantId ?? null}::uuid, ${e.actorType ?? 'user'}, ${e.actorId ?? null}::uuid,
    ${e.action}, ${e.entityType ?? null}, ${e.entityId ?? null}::uuid, null, null, ${req.id}::uuid, ${req.ip}::inet,
    ${(req.headers['user-agent'] ?? '').slice(0, 300) || null}, null, ${JSON.stringify(meta)}::jsonb)`);
}
