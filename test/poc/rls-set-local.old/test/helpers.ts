import { sql } from 'drizzle-orm';
import type { Db } from '../src/db';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** 컨텍스트 없이 bz_app 역할로만 트랜잭션을 연다(래퍼를 거치지 않은 질의 = 운영의 bz_app 풀 연결 그대로). */
export function asAppNoCtx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role bz_app`);
    return fn(tx);
  });
}

/** 헛통과 방지: 지금 역할이 슈퍼유저·BYPASSRLS가 아님을 확인한다. */
export async function assertUnprivileged(tx: Tx): Promise<void> {
  const r = await tx.execute<{ u: string; s: boolean; b: boolean }>(
    sql`select current_user as u, rolsuper as s, rolbypassrls as b from pg_roles where rolname = current_user`,
  );
  const row = r.rows[0];
  if (!row || row.u !== 'bz_app' || row.s || row.b) throw new Error(`privileged role in test: ${JSON.stringify(row)}`);
}

export async function count(tx: Tx, where = sql`true`): Promise<number> {
  const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from app.customer where ${where}`);
  return r.rows[0]!.n;
}

/** Postgres SQLSTATE. drizzle가 감싼 오류면 cause에서 꺼낸다. */
export function pgCode(e: unknown): string | undefined {
  const o = e as { code?: string; cause?: { code?: string } };
  return o.code ?? o.cause?.code;
}

export async function expectPgError(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
  } catch (e) {
    if (pgCode(e) === code) return;
    throw new Error(`expected SQLSTATE ${code}, got ${pgCode(e)}: ${String(e)}`, { cause: e });
  }
  throw new Error(`expected SQLSTATE ${code}, but succeeded`);
}
