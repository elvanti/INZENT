import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { sql } from 'drizzle-orm';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { loadMigrations, migrate } from '../src/migrate';

/** 로컬 PG 없이(PRoot) 실제 Postgres 엔진으로 검증하기 위한 인메모리 DB. 연결은 슈퍼유저 1개뿐이다. */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
export const SLOW = { timeout: 60_000 };

export type TestDb = { pg: PGlite; db: PgliteDatabase };
type Tx = Parameters<Parameters<PgliteDatabase['transaction']>[0]>[0];

export async function emptyDb(): Promise<TestDb> {
  const pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  return { pg, db: drizzle({ client: pg }) };
}

/** 전 마이그레이션을 적용한 새 DB. */
export async function freshDb(): Promise<TestDb> {
  const t = await emptyDb();
  await migrate(t.pg, loadMigrations(MIGRATIONS_DIR));
  return t;
}

export const APP_ROLES = ['bz_app', 'bz_crypto', 'bz_jobs', 'bz_operator'] as const;
export type AppRole = (typeof APP_ROLES)[number];
const ROLE_SQL = Object.fromEntries(APP_ROLES.map((r) => [r, sql.raw(r)])) as Record<AppRole, ReturnType<typeof sql.raw>>;

/** 테스트 전용: 트랜잭션 안에서 앱 역할로 내려간다(운영은 그 역할로 접속하므로 필요 없음). */
export function asRole<T>(db: PgliteDatabase, role: AppRole, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role ${ROLE_SQL[role]}`);
    return fn(tx);
  });
}

/** Postgres SQLSTATE(drizzle가 감싼 오류면 cause에서). */
export function pgCode(e: unknown): string | undefined {
  const o = e as { code?: string; cause?: { code?: string } };
  return o.code ?? o.cause?.code;
}
export async function expectPgError(p: Promise<unknown>, code: string): Promise<void> {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  if (err === undefined) throw new Error(`expected SQLSTATE ${code}, but succeeded`);
  if (pgCode(err) !== code) throw new Error(`expected SQLSTATE ${code}, got ${pgCode(err)}: ${String(err)}`, { cause: err });
}
