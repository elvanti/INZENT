import { sql } from 'drizzle-orm';
import type { Db } from './db';

export type TenantRole = 'owner' | 'admin' | 'planner' | 'assistant';
export type TenantCtx = { tenantId: string; userId: string; role: TenantRole };

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** 최상위 db 또는 이미 열린 트랜잭션(tx). tx를 넘기면 savepoint 안에서 실행되지만 설정한 컨텍스트는 바깥 트랜잭션 끝까지 남는다(RESULT.md 이식 시 주의). */
export type Runner = Db | Tx;

export class TenantContextError extends Error {
  override name = 'TenantContextError';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES: ReadonlySet<string> = new Set<TenantRole>(['owner', 'admin', 'planner', 'assistant']);
// SET ROLE은 파라미터 바인딩이 안 되므로 허용 목록의 고정 식별자만 쓴다.
const DB_ROLES = { bz_app: sql.raw('bz_app') } as const;

function assertCtx(ctx: TenantCtx): void {
  if (!UUID.test(ctx.tenantId)) throw new TenantContextError('tenantId must be a UUID');
  if (!UUID.test(ctx.userId)) throw new TenantContextError('userId must be a UUID');
  if (!ROLES.has(ctx.role)) throw new TenantContextError(`unknown role: ${String(ctx.role)}`);
}

/**
 * 트랜잭션 하나에 테넌트 컨텍스트(app.tenant_id·user_id·role)를 set_config(…, true)로 걸고 fn을 실행한다.
 * 커밋·롤백과 함께 컨텍스트가 사라지므로 풀 연결 재사용 시 누수가 없다(schema §4-2).
 * - 형식이 틀린 ctx는 트랜잭션을 열기 전에 거부한다.
 * - 이미 컨텍스트가 있는 연결·트랜잭션에서는 거부한다(테넌트 바꿔 끼우기·세션 SET 누수 차단).
 * - opts.dbRole: PGlite처럼 슈퍼유저 연결 하나뿐인 테스트 환경 전용. 운영은 bz_app으로 접속하므로 쓰지 않는다.
 */
export async function withTenant<T>(
  runner: Runner,
  ctx: TenantCtx,
  fn: (tx: Tx) => Promise<T>,
  opts: { dbRole?: keyof typeof DB_ROLES } = {},
): Promise<T> {
  assertCtx(ctx);
  return runner.transaction(async (tx) => {
    if (opts.dbRole) await tx.execute(sql`set local role ${DB_ROLES[opts.dbRole]}`);
    const cur = await tx.execute<{ t: string | null }>(sql`select current_setting('app.tenant_id', true) as t`);
    if (cur.rows[0]?.t) throw new TenantContextError('tenant context already set on this connection');
    await tx.execute(sql`select set_config('app.tenant_id', ${ctx.tenantId}, true),
                                set_config('app.user_id', ${ctx.userId}, true),
                                set_config('app.role', ${ctx.role}, true)`);
    return fn(tx);
  });
}

/**
 * 풀 시작 시 1회: 지금 접속 역할이 슈퍼유저·BYPASSRLS면 거부한다. 그런 역할에서는 FORCE RLS까지 무시되어
 * withTenant를 거쳐도 모든 테넌트 행이 보인다(접속 URL 설정 실수 대비, 리뷰 M1).
 */
export async function assertAppRole(runner: Runner): Promise<void> {
  const r = await runner.execute<{ u: string; privileged: boolean }>(
    sql`select current_user as u, (rolsuper or rolbypassrls) as privileged from pg_roles where rolname = current_user`,
  );
  const row = r.rows[0];
  if (!row || row.privileged) throw new TenantContextError(`privileged DB role: ${row?.u ?? 'unknown'}`);
}
