import { sql } from 'drizzle-orm';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { withTenant, withUser, type TenantCtx } from '../src/tenant';
import type { AppRole } from './harness';

// 테넌트 A: owner OA, admin AA, planner PA, assistant SA(PA에 배정). 테넌트 B: owner OB. 운영자 STAFF.
const u = (n: string) => `00000000-0000-4000-8000-0000000000${n}`;
export const TA = u('0a');
export const TB = u('0b');
export const OA = u('a1');
export const AA = u('a2');
export const PA = u('a3');
export const SA = u('a4');
export const OB = u('b1');
export const STAFF = u('c1');
export const NEW = u('d1');
// 기기 키: PA 세대1 기기 DA1·DA2(active), DAP(pending). OB 세대1 기기 DB1(active). DEK: KA(TA, PA), KB(TB, OB).
export const DA1 = u('e1');
export const DA2 = u('e2');
export const DAP = u('e3');
export const DB1 = u('e4');
export const KA = u('f1');
export const KB = u('f2');
export const P256 = 'hpke-p256-sha256-aes256gcm';

/** 슈퍼유저(RLS 우회)로 넣는 시드. 모든 tenant_id 테이블에 A·B 행이 있어야 한다(격리 자동 테스트가 확인). */
export const SEED_M2 = `
insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'arn:test', 'active');
insert into ref.feature_flag (key, default_enabled, description) values ('demo', false, '테스트'), ('beta', true, '테스트');
insert into app.tenant (id, kind, name) values ('${TA}', 'org', 'A 지점'), ('${TB}', 'solo', 'B 개인');
insert into app.app_user (id, email, password_hash, name) values
  ('${OA}', 'oa@x.com', 'h', 'OA'), ('${AA}', 'aa@x.com', 'h', 'AA'), ('${PA}', 'pa@x.com', 'h', 'PA'),
  ('${SA}', 'sa@x.com', 'h', 'SA'), ('${OB}', 'ob@x.com', 'h', 'OB'), ('${STAFF}', 'staff@x.com', 'h', 'STAFF'),
  ('${NEW}', 'new@x.com', 'h', 'NEW');
insert into app.membership (tenant_id, user_id, role, status, joined_at) values
  ('${TA}', '${OA}', 'owner', 'active', now()), ('${TA}', '${AA}', 'admin', 'active', now()),
  ('${TA}', '${PA}', 'planner', 'active', now()), ('${TA}', '${SA}', 'assistant', 'active', now()),
  ('${TB}', '${OB}', 'owner', 'active', now());
insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values
  ('${TA}', '${SA}', '${PA}'), ('${TB}', '${OB}', '${OB}');
insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by) values
  ('${TA}', 'x@x.com', 'planner', '\\x01', now() + interval '1 day', '${AA}'),
  ('${TB}', 'y@x.com', 'planner', '\\x02', now() + interval '1 day', '${OB}');
insert into app.platform_staff (user_id, role) values ('${STAFF}', 'support');
insert into app.support_access_grant (tenant_id, staff_user_id, approved_by, reason, starts_at, expires_at) values
  ('${TA}', '${STAFF}', '${OA}', 'r', now(), now() + interval '1 hour'),
  ('${TB}', '${STAFF}', '${OB}', 'r', now(), now() + interval '1 hour');
insert into app.tenant_feature_flag (tenant_id, key, enabled) values ('${TA}', 'demo', true), ('${TB}', 'demo', false);
insert into app.auth_session (user_id, active_tenant_id, expires_at) values
  ('${PA}', '${TA}', now() + interval '30 days'), ('${OB}', '${TB}', now() + interval '30 days');
insert into app.password_reset_token (user_id, token_hash, expires_at) values ('${PA}', '\\x03', now() + interval '30 minutes');
insert into app.user_totp (user_id, secret_kms_enc, kms_key_version) values ('${PA}', '\\x04', 1);
insert into app.mfa_recovery_code (user_id, code_hash) values ('${PA}', '\\x05');
insert into app.key_generation (user_id, generation) values ('${PA}', 1), ('${OB}', 1);
insert into app.device_key (id, user_id, generation, public_key, public_key_sha256, platform, status, approved_at) values
  ('${DA1}', '${PA}', 1, '\\x0a01', '\\xa1', 'browser', 'active', now()),
  ('${DA2}', '${PA}', 1, '\\x0a02', '\\xa2', 'pwa', 'active', now()),
  ('${DAP}', '${PA}', 1, '\\x0a03', '\\xa3', 'browser', 'pending', null),
  ('${DB1}', '${OB}', 1, '\\x0b01', '\\xb1', 'browser', 'active', now());
insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values
  ('${KA}', '${TA}', '${PA}', 1, 'planner_device'), ('${KB}', '${TB}', '${OB}', 1, 'planner_device');
insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values
  ('${KA}', '${DA1}', '${P256}', '\\x01', '\\x01'), ('${KA}', '${DA2}', '${P256}', '\\x02', '\\x02'),
  ('${KB}', '${DB1}', '${P256}', '\\x03', '\\x03');
insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation) values
  ('${TA}', '${PA}', 'customer', gen_random_uuid(), 'rrn_enc', '${KA}', 1),
  ('${TB}', '${OB}', 'customer', gen_random_uuid(), 'rrn_enc', '${KB}', 1);
select audit.append('${TA}', 'user', '${PA}', 'login', null, null, null, null, null, '203.0.113.7', 'ua', null, '{}'),
       audit.append('${TB}', 'user', '${OB}', 'login', null, null, null, null, null, null, null, null, null);
insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id) values
  ('${TA}', 'claim.signed', 'claim', gen_random_uuid()), ('${TB}', 'claim.signed', 'claim', gen_random_uuid());
`;

type Tx = Parameters<Parameters<PgliteDatabase['transaction']>[0]>[0];
const ROLE = { bz_app: sql.raw('bz_app'), bz_crypto: sql.raw('bz_crypto'), bz_jobs: sql.raw('bz_jobs'), bz_operator: sql.raw('bz_operator') };

/** 테넌트 컨텍스트 + 앱 역할(기본 bz_app)로 실행. PGlite 슈퍼유저 연결이라 역할은 fn 앞에서 내린다(테스트 전용). */
export const inTenant = <T>(db: PgliteDatabase, ctx: TenantCtx, fn: (tx: Tx) => Promise<T>, role: AppRole = 'bz_app') =>
  withTenant(db, ctx, async (tx) => (await tx.execute(sql`set local role ${ROLE[role]}`), fn(tx)));
export const asUser = <T>(db: PgliteDatabase, userId: string, fn: (tx: Tx) => Promise<T>, role: AppRole = 'bz_app') =>
  withUser(db, userId, async (tx) => (await tx.execute(sql`set local role ${ROLE[role]}`), fn(tx)));

export const ctx = (tenantId: string, userId: string, role: TenantCtx['role']): TenantCtx => ({ tenantId, userId, role });
