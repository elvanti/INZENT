import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

export type TenantRole = 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
/** deviceId: 민감 경로(bz_crypto)에서 요청 기기 = access 토큰 dev 클레임. data_key_wrap 정책이 이 값만 본다. */
export type TenantCtx = { tenantId: string; userId: string; role: TenantRole; deviceId?: string };

/** 드라이버 무관 Drizzle DB(또는 트랜잭션 — PgTransaction도 PgDatabase다). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = PgDatabase<PgQueryResultHKT, any, any>;
type TxOf<D extends AnyDb> = Parameters<Parameters<D['transaction']>[0]>[0];

export class TenantContextError extends Error {
  override name = 'TenantContextError';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES: ReadonlySet<string> = new Set<TenantRole>(['owner', 'admin', 'team_lead', 'planner', 'assistant']);

function rowsOf<T>(r: unknown): T[] {
  // node-postgres·PGlite 모두 { rows }. 드라이버가 배열을 직접 돌려주는 경우도 받는다.
  return Array.isArray(r) ? (r as T[]) : ((r as { rows?: T[] }).rows ?? []);
}

function assertCtx(ctx: TenantCtx): void {
  if (!UUID.test(ctx.tenantId)) throw new TenantContextError('tenantId must be a UUID');
  if (!UUID.test(ctx.userId)) throw new TenantContextError('userId must be a UUID');
  if (!ROLES.has(ctx.role)) throw new TenantContextError(`unknown role: ${String(ctx.role)}`);
  if (ctx.deviceId !== undefined && !UUID.test(ctx.deviceId)) throw new TenantContextError('deviceId must be a UUID');
}

/**
 * 연결·바깥 트랜잭션에 app.tenant_id·user_id·role 중 하나라도 남아 있으면 거부한다
 * (테넌트 바꿔 끼우기·세션 SET 오염 차단, #28 비차단 1: role만 오염된 경우 포함).
 */
async function assertNoContext(tx: { execute: AnyDb['execute'] }): Promise<void> {
  const cur = rowsOf<{ t: string | null; u: string | null; r: string | null }>(
    await tx.execute(
      sql`select current_setting('app.tenant_id', true) as t, current_setting('app.user_id', true) as u,
                 current_setting('app.role', true) as r`,
    ),
  );
  if (cur[0]?.t || cur[0]?.u || cur[0]?.r) throw new TenantContextError('context already set on this connection');
}

/**
 * 트랜잭션 하나에 테넌트 컨텍스트(app.tenant_id·user_id·role)를 set_config(…, true)로 걸고 fn을 실행한다(schema §4-2).
 * 커밋·롤백과 함께 컨텍스트가 사라져 풀 연결 재사용 시 누수가 없다.
 * - ctx 형식이 틀리면 트랜잭션을 열기 전에 거부한다.
 * - 이미 컨텍스트가 있는 연결·트랜잭션이면 거부한다(테넌트 바꿔 끼우기·세션 SET 오염 차단).
 *   node-postgres에서는 이 오류가 나면 그 클라이언트를 release(true)로 버린다.
 * - 요청 경계에서 db로 한 번만 부른다. tx를 넘기면 savepoint 안에서 설정되지만 값은 바깥 트랜잭션 끝까지 남는다.
 */
export async function withTenant<D extends AnyDb, T>(
  db: D,
  ctx: TenantCtx,
  fn: (tx: TxOf<D>) => Promise<T>,
): Promise<T> {
  assertCtx(ctx);
  return db.transaction(async (tx) => {
    await assertNoContext(tx);
    await tx.execute(sql`select set_config('app.tenant_id', ${ctx.tenantId}, true),
                                set_config('app.user_id', ${ctx.userId}, true),
                                set_config('app.role', ${ctx.role}, true),
                                set_config('app.device_id', ${ctx.deviceId ?? ''}, true)`);
    return fn(tx as TxOf<D>);
  }) as Promise<T>;
}

/**
 * 로그인 후·테넌트 선택 전 단계(내 계정·내 세션·소속 테넌트 목록): app.user_id만 건다. tenant·role은 비운다.
 * withTenant와 같은 검증·누수 규칙. 이미 테넌트·사용자 컨텍스트가 있으면 거부한다.
 */
export async function withUser<D extends AnyDb, T>(db: D, userId: string, fn: (tx: TxOf<D>) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new TenantContextError('userId must be a UUID');
  return db.transaction(async (tx) => {
    await assertNoContext(tx);
    // 테넌트·역할을 명시적으로 비운다(#28 비차단 1: 주석과 실제 동작 일치)
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true),
                                set_config('app.tenant_id', '', true),
                                set_config('app.role', '', true)`);
    return fn(tx as TxOf<D>);
  }) as Promise<T>;
}

/**
 * 풀 생성 직후 1회: 접속 역할이 슈퍼유저·BYPASSRLS면 거부한다. 그런 역할은 FORCE RLS까지 무시해
 * withTenant를 거쳐도 모든 테넌트 행이 보인다(접속 URL 설정 실수 대비).
 */
export async function assertAppRole(db: AnyDb): Promise<void> {
  const rows = rowsOf<{ u: string; s: string; up: boolean; sp: boolean }>(
    await db.execute(
      sql`select current_user::text as u, session_user::text as s,
                 (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as up,
                 (select rolsuper or rolbypassrls from pg_roles where rolname = session_user) as sp`,
    ),
  );
  const row = rows[0];
  if (!row || row.up) throw new TenantContextError(`privileged DB role: ${row?.u ?? 'unknown'}`);
  // D-025·TASK-004d ③: 슈퍼유저로 접속해 SET ROLE로 내려온 연결은 RESET ROLE로 언제든 되돌아갈 수 있다 → 거부.
  // 접속 역할(session_user) 자체가 앱 역할이어야 한다.
  if (row.sp || row.s !== row.u)
    throw new TenantContextError(
      `connection must log in as the app role (session_user ${row.s}, current_user ${row.u})`,
    );
}
