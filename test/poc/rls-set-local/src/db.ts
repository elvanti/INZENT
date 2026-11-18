import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { SEED_SQL } from './fixtures';

export type Db = PgliteDatabase;
export type TestDb = { pg: PGlite; db: Db };

const SCHEMA_SQL = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/** 인메모리 Postgres(PGlite)에 스키마·시드를 적용해 돌려준다. 호출마다 새 DB. */
export async function createTestDb(): Promise<TestDb> {
  const pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await pg.exec(SCHEMA_SQL);
  await pg.exec(SEED_SQL);
  return { pg, db: drizzle({ client: pg }) };
}
