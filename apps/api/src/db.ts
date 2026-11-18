// API의 DB 접근 단위. 요청마다 트랜잭션 하나, 컨텍스트는 그 트랜잭션에만(SET LOCAL, schema §4-2).
// 운영 풀은 bz_app으로 직접 로그인한다(assertAppRole). 테스트(PGlite 슈퍼유저)는 lowerRole로 트랜잭션 첫 줄에서 역할을 내린다.
import { withTenant, withUser, type TenantCtx } from '@bozone/db';
import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDb = PgDatabase<PgQueryResultHKT, any, any>;
export type Tx = Parameters<Parameters<AnyDb['transaction']>[0]>[0];

export interface DbRunner {
  /** 로그인 전(컨텍스트 없음): 가입·로그인·refresh·재설정 */
  anon<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** 로그인 후·테넌트 선택 전: 본인 계정·TOTP·초대 수락 */
  user<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  tenant<T>(ctx: TenantCtx, fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export function createDbRunner(db: AnyDb, opts: { lowerRole?: 'bz_app' } = {}): DbRunner {
  const lower = async (tx: Tx) => {
    if (opts.lowerRole) await tx.execute(sql.raw(`set local role ${opts.lowerRole}`));
  };
  return {
    anon: (fn) => db.transaction(async (tx) => (await lower(tx), fn(tx))),
    user: (userId, fn) => withUser(db, userId, async (tx) => (await lower(tx as Tx), fn(tx as Tx))),
    tenant: (ctx, fn) => withTenant(db, ctx, async (tx) => (await lower(tx as Tx), fn(tx as Tx))),
  };
}

export const rowsOf = <T>(r: unknown): T[] => (r as { rows: T[] }).rows;
