// support.ts 의 실 PG 어댑터(poolClient)가 migrate() 의 SqlClient 계약(query·exec·transaction)을 지키는지 확인한다.
// 실 PG 없이: pg 풀 표면을 흉내 낸 가짜가 PGlite 에 위임한다(매개변수 없는 질의는 여러 문장 → 결과 배열, pg 와 같은 모양).
// CI db-postgres 에서 concurrency-pg 가 'client.transaction is not a function' 으로 멈췄던 회귀(93cd9dc)를 막는다.
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { poolClient, type PoolLike } from './support';

let db: PGlite;
const calls: string[] = [];
const run = async (q: string, p?: unknown[]) =>
  p === undefined ? ((await db.exec(q)) as { rows: unknown[] }[]) : await db.query(q, p);
const fakePool: PoolLike = {
  query: run,
  async connect() {
    calls.push('connect');
    return {
      query: async (q: string, p?: unknown[]) => {
        if (/^(begin|commit|rollback)$/.test(q)) calls.push(q);
        const r = await run(q, p);
        return Array.isArray(r) ? (r.at(-1) ?? { rows: [] }) : r;
      },
      release: () => void calls.push('release'),
    };
  },
};

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
}, 60_000);
afterAll(async () => {
  await db?.close();
});

describe('poolClient(실 PG 어댑터) → migrate()', { timeout: 120_000 }, () => {
  it('전 마이그레이션을 파일마다 트랜잭션으로 적용한다(begin·commit·release 짝)', async () => {
    const all = loadMigrations(MIGRATIONS_DIR);
    const applied = await migrate(poolClient(fakePool), all);
    expect(applied).toEqual(all.map((m) => m.id));
    const n = all.length;
    // 파일마다 1개 + 원장 생성 1개(같은 advisory 잠금 안에서 만든다)
    expect(calls.filter((c) => c === 'begin')).toHaveLength(n + 1);
    expect(calls.filter((c) => c === 'commit')).toHaveLength(n + 1);
    expect(calls.filter((c) => c === 'release')).toHaveLength(n + 1);
    expect((await poolClient(fakePool).query<{ n: number }>('select count(*)::int n from public.schema_migrations')).rows[0]!.n).toBe(n);
  });

  it('트랜잭션 안에서 실패하면 rollback 하고 연결을 돌려준 뒤 오류를 그대로 던진다', async () => {
    calls.length = 0;
    const c = poolClient(fakePool);
    await expect(
      c.transaction(async (tx) => {
        await tx.exec('create table public.t_rollback (x int)');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(calls).toEqual(['connect', 'begin', 'rollback', 'release']);
    expect((await c.query<{ n: number }>(`select count(*)::int n from pg_tables where tablename = 't_rollback'`)).rows[0]!.n).toBe(0);
  });

  it('여러 문장 exec 결과(배열)에서 query 는 마지막 결과 행을 돌려준다', async () => {
    const r = await poolClient(fakePool).query<{ v: number }>('select 1 as v; select 2 as v');
    expect(r.rows).toEqual([{ v: 2 }]);
  });
});
