// DB 접근: 요청마다 트랜잭션 하나. 운영은 bz_operator 로 로그인한 풀, 테스트(PGlite 슈퍼유저)는 트랜잭션 첫 줄에서 역할을 내린다.
export interface Sql {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}
export interface Db {
  tx<T>(fn: (q: Sql) => Promise<T>): Promise<T>;
}

/** pg.Pool(연결을 빌려 트랜잭션) 또는 단일 연결(PGlite) */
export function createDb(
  source: { connect(): Promise<Sql & { release(): void }> } | Sql,
  opts: { lowerRole?: 'bz_operator' } = {},
): Db {
  // 단일 연결은 동시 트랜잭션을 섞지 않게 차례로 돈다
  let chain: Promise<unknown> = Promise.resolve();
  const run = async <T>(q: Sql, fn: (q: Sql) => Promise<T>): Promise<T> => {
    await q.query('begin');
    try {
      if (opts.lowerRole) await q.query(`set local role ${opts.lowerRole}`);
      const out = await fn(q);
      await q.query('commit');
      return out;
    } catch (e) {
      await q.query('rollback').catch(() => undefined);
      throw e;
    }
  };
  return {
    tx(fn) {
      if ('connect' in source) {
        return source.connect().then(async (c) => {
          try {
            return await run(c, fn);
          } finally {
            c.release();
          }
        });
      }
      const p = chain.then(() => run(source, fn));
      chain = p.catch(() => undefined);
      return p;
    },
  };
}
