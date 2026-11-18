import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import pg from 'pg';
import { loadMigrations, migrate, type SqlRunner } from '../src/migrate';

/**
 * 테스트 DB. 기본은 PGlite(인메모리, 로컬 PG 없이 PRoot에서도 돈다, D-025 1).
 * BZ_PG_URL(슈퍼유저 접속 URL)이 있으면 실제 PostgreSQL에 테스트마다 새 데이터베이스를 만들어 같은 테스트를 돌린다
 * (CI postgres:17 잡, D-025 2·TASK-004d). 역할은 클러스터 전역이라 실 PG 모드는 파일을 직렬로 돌린다(--no-file-parallelism).
 */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
export const SLOW = { timeout: 60_000 };
export const PG_URL = process.env.BZ_PG_URL;
export const REAL_PG = Boolean(PG_URL);

/** 테스트가 쓰는 연결 표면(PGlite와 node-postgres 어댑터 공통). */
export interface TestPg extends SqlRunner {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
/** db는 실 PG 모드에서 node-postgres Drizzle이다. 런타임 API가 같아 PGlite 타입으로 다룬다(테스트 전용). */
export type TestDb = { pg: TestPg; db: PgliteDatabase };
type Tx = Parameters<Parameters<PgliteDatabase['transaction']>[0]>[0];

if (REAL_PG) {
  // int8을 PGlite처럼 number로(테스트 값은 안전 정수 범위). 운영 코드는 Drizzle 열 정의(mode: 'number')가 맡는다.
  pg.types.setTypeParser(20, (v) => Number(v));
}

/** URL의 데이터베이스 이름만 바꾼다. */
export function pgUrlFor(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

function poolRunner(pool: pg.Pool): Omit<TestPg, 'close'> {
  const run = async <T>(q: string, params?: unknown[]) => {
    const r = await pool.query(q, params as unknown[] | undefined);
    // 여러 문장(exec)은 결과 배열이 온다 — 마지막 것만 쓴다
    const last = Array.isArray(r) ? (r as pg.QueryResult[]).at(-1) : r;
    return { rows: (last?.rows ?? []) as T[] };
  };
  return {
    query: run,
    exec: (q: string) => pool.query(q),
    async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const out = await fn({
          query: async <R>(q: string, p?: unknown[]) => ({ rows: (await c.query(q, p as unknown[] | undefined)).rows as R[] }),
          exec: (q: string) => c.query(q),
        });
        await c.query('commit');
        return out;
      } catch (e) {
        await c.query('rollback').catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
  };
}

/** 실 PG: 새 데이터베이스 + 슈퍼유저 풀(테스트는 SET LOCAL ROLE로 앱 역할로 내린다, PGlite와 같은 코드). */
async function emptyRealDb(): Promise<TestDb & { database: string }> {
  const admin = new pg.Client({ connectionString: PG_URL });
  await admin.connect();
  const database = `bz_t_${randomBytes(6).toString('hex')}`;
  await admin.query(`create database ${database}`);
  await admin.end();
  const pool = new pg.Pool({ connectionString: pgUrlFor(PG_URL!, database), max: 4 });
  // 정리 때 drop database … with (force)가 남은 유휴 연결을 끊으면(57P01) 풀이 'error'를 낸다 — 듣는 쪽이 없으면 처리되지 않은 오류가 된다
  pool.on('error', () => undefined);
  const runner = poolRunner(pool);
  return {
    database,
    db: drizzlePg({ client: pool }) as unknown as PgliteDatabase,
    pg: {
      ...runner,
      async close() {
        await pool.end();
        const a = new pg.Client({ connectionString: PG_URL });
        await a.connect();
        await a.query(`drop database if exists ${database} with (force)`);
        await a.end();
      },
    },
  };
}

export async function emptyDb(): Promise<TestDb> {
  if (REAL_PG) return emptyRealDb();
  const pgl = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  return { pg: pgl as unknown as TestPg, db: drizzle({ client: pgl }) };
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

/** 바뀐 행 수. PGlite는 affectedRows, node-postgres는 rowCount(실 PG 잡에서 같은 테스트가 돌게). */
export function affected(r: unknown): number | undefined {
  const o = r as { affectedRows?: number; rowCount?: number | null };
  return o.affectedRows ?? o.rowCount ?? undefined;
}
