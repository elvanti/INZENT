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
`;

type Tx = Parameters<Parameters<PgliteDatabase['transaction']>[0]>[0];
const ROLE = { bz_app: sql.raw('bz_app'), bz_crypto: sql.raw('bz_crypto'), bz_jobs: sql.raw('bz_jobs'), bz_operator: sql.raw('bz_operator') };

/** 테넌트 컨텍스트 + 앱 역할(기본 bz_app)로 실행. PGlite 슈퍼유저 연결이라 역할은 fn 앞에서 내린다(테스트 전용). */
export const inTenant = <T>(db: PgliteDatabase, ctx: TenantCtx, fn: (tx: Tx) => Promise<T>, role: AppRole = 'bz_app') =>
  withTenant(db, ctx, async (tx) => (await tx.execute(sql`set local role ${ROLE[role]}`), fn(tx)));
export const asUser = <T>(db: PgliteDatabase, userId: string, fn: (tx: Tx) => Promise<T>, role: AppRole = 'bz_app') =>
  withUser(db, userId, async (tx) => (await tx.execute(sql`set local role ${ROLE[role]}`), fn(tx)));

export const ctx = (tenantId: string, userId: string, role: TenantCtx['role']): TenantCtx => ({ tenantId, userId, role });
