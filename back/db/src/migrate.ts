import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 드라이버 무관 최소 인터페이스. PGlite는 그대로 맞고, node-postgres는 어댑터 하나로 붙인다(TASK-014). */
export interface SqlRunner {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}
export interface SqlClient extends SqlRunner {
  transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
}

export type Migration = { id: string; name: string; sql: string; checksum: string };

export class MigrationError extends Error {
  override name = 'MigrationError';
}

const FILE = /^(\d{4})_([a-z0-9_]+)\.sql$/;

/** dir의 NNNN_<name>.sql을 번호순으로 읽는다. 번호는 0000부터 빈틈·중복 없이 이어져야 한다. */
export function loadMigrations(dir: string): Migration[] {
  // 번호로 시작하거나 .sql류 확장자인 파일은 모두 형식을 지켜야 한다(오타 파일을 조용히 건너뛰면 그 마이그레이션이 영영 빠진다).
  const files = readdirSync(dir)
    .filter((f) => /^\d{4}/.test(f) || /\.sql/i.test(f))
    .sort();
  return files.map((f, i) => {
    const m = FILE.exec(f);
    if (!m) throw new MigrationError(`bad migration file name: ${f} (want NNNN_lower_snake.sql)`);
    const [, id, name] = m as unknown as [string, string, string];
    if (Number(id) !== i)
      throw new MigrationError(`migration numbering broken at ${f}: expected ${String(i).padStart(4, '0')}`);
    const sql = readFileSync(join(dir, f), 'utf8');
    // CRLF 체크아웃(Windows)에서도 같은 체크섬이 나오도록 줄바꿈을 LF로 맞춰 해시한다.
    const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
    return { id, name, sql, checksum };
  });
}

const LEDGER = `create table if not exists public.schema_migrations (
  id text primary key, name text not null, checksum text not null, applied_at timestamptz not null default now())`;

/**
 * 미적용 마이그레이션을 파일당 트랜잭션 하나로 적용하고 이번에 적용한 id를 돌려준다.
 * 이미 적용된 파일의 내용이 바뀌었거나 사라졌으면 아무것도 적용하지 않고 MigrationError(전진 수정만, schema §7).
 */
export async function migrate(client: SqlClient, migrations: Migration[]): Promise<string[]> {
  // 원장 생성도 같은 잠금 안에서(두 러너가 동시에 처음 돌면 create table if not exists 가 카탈로그 충돌로 실패할 수 있다)
  await client.transaction(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtext('bozone.migrate'))`);
    await tx.exec(LEDGER);
  });
  const done = new Map(
    (
      await client.query<{ id: string; checksum: string }>('select id, checksum from public.schema_migrations')
    ).rows.map((r) => [r.id, r.checksum]),
  );
  const byId = new Map(migrations.map((m) => [m.id, m]));
  for (const [id, sum] of done) {
    const m = byId.get(id);
    if (!m) throw new MigrationError(`applied migration ${id} is missing from the migrations directory`);
    if (m.checksum !== sum)
      throw new MigrationError(`applied migration ${id}_${m.name} was modified (checksum mismatch)`);
  }

  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    try {
      const ran = await client.transaction(async (tx) => {
        // 동시에 두 러너가 돌면 직렬화하고, 먼저 끝난 쪽이 적용한 파일은 건너뛴다.
        await tx.query(`select pg_advisory_xact_lock(hashtext('bozone.migrate'))`);
        const again = await tx.query('select 1 from public.schema_migrations where id = $1', [m.id]);
        if (again.rows.length > 0) return false;
        await tx.exec(m.sql);
        await tx.query('insert into public.schema_migrations (id, name, checksum) values ($1, $2, $3)', [
          m.id,
          m.name,
          m.checksum,
        ]);
        return true;
      });
      if (ran) applied.push(m.id);
    } catch (e) {
      throw new MigrationError(`migration ${m.id}_${m.name} failed: ${(e as Error).message}`, { cause: e });
    }
  }
  return applied;
}
