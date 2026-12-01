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
  /**
   * 민감 경로(bz_crypto 풀, modules/sensitive 전용 — 경계 R9). 암호문·요청 기기(deviceId) 앞 래핑본을 읽는다.
   * 운영은 bz_crypto로 로그인한 별도 풀, 테스트는 같은 연결에서 bz_crypto로 내린다.
   */
  crypto<T>(ctx: TenantCtx & { deviceId: string }, fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export function createDbRunner(db: AnyDb, opts: { lowerRole?: 'bz_app'; cryptoDb?: AnyDb } = {}): DbRunner {
  const lower = async (tx: Tx) => {
    if (opts.lowerRole) await tx.execute(sql.raw(`set local role ${opts.lowerRole}`));
  };
  const cryptoDb = opts.cryptoDb ?? db;
  return {
    anon: (fn) => db.transaction(async (tx) => (await lower(tx), fn(tx))),
    user: (userId, fn) => withUser(db, userId, async (tx) => (await lower(tx as Tx), fn(tx as Tx))),
    tenant: (ctx, fn) => withTenant(db, ctx, async (tx) => (await lower(tx as Tx), fn(tx as Tx))),
    crypto: (ctx, fn) =>
      withTenant(cryptoDb, ctx, async (tx) => {
        if (opts.lowerRole) await (tx as Tx).execute(sql.raw('set local role bz_crypto'));
        return fn(tx as Tx);
      }),
  };
}

export const rowsOf = <T>(r: unknown): T[] => (r as { rows: T[] }).rows;

/** drizzle가 감싼 Postgres 오류(cause)의 SQLSTATE·메시지·제약 이름. PG 오류가 아니면 빈 객체 */
export type PgCause = { code?: string; message?: string; constraint?: string };
export const pgCause = (e: unknown): PgCause => (e as { cause?: PgCause }).cause ?? {};
