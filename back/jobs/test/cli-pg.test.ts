// R44: 실 PostgreSQL 경로. BZ_PG_URL(슈퍼유저 접속 URL)이 있을 때만 돈다(CI db-postgres 잡 연결은 R14).
// README §최초 1회 준비를 슈퍼유저로 한 뒤, CLI 는 bz_migrator·bz_jobs LOGIN 연결(pgConnect)로만 실행한다.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main, pgConnect, type Deps } from '../src/cli';

const PG_URL = process.env.BZ_PG_URL;
const PASSWORD = 'bz_ci_only'; // CI 전용(back/db/test/pg-real.test.ts 와 같다). 운영은 시크릿으로 주입
const DATA = fileURLToPath(new URL('../../../data', import.meta.url));

const urlFor = (database: string, user?: string) => {
  const u = new URL(PG_URL!);
  u.pathname = `/${database}`;
  if (user) {
    u.username = user;
    u.password = PASSWORD;
  }
  return u.toString();
};
async function su(database: string, sql: string): Promise<void> {
  const c = new pg.Client({ connectionString: urlFor(database) });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}

describe.skipIf(!PG_URL)('jobs CLI 실 PostgreSQL(R44)', () => {
  const database = `bz_jobs_${randomBytes(6).toString('hex')}`;
  let env: NodeJS.ProcessEnv;
  const run = async (...argv: string[]) => {
    const outs: string[] = [];
    const errs: string[] = [];
    const d: Deps = { connect: pgConnect, out: (l) => void outs.push(l), err: (l) => void errs.push(l) };
    const code = await main(argv, env, d);
    return { code, errs, last: () => JSON.parse(outs.at(-1)!) as Record<string, unknown> };
  };

  beforeAll(async () => {
    const admin = new URL(PG_URL!).pathname.slice(1) || 'postgres';
    // 역할은 클러스터 전역이라 이미 있을 수 있다(다른 테스트·재실행) — 없을 때만 만든다
    await su(
      admin,
      `do $$ declare r record; begin
         for r in select * from (values ('bz_owner', false), ('bz_app', true), ('bz_crypto', true), ('bz_jobs', true),
                                        ('bz_operator', true), ('bz_migrator', true)) v(n, l) loop
           if not exists (select 1 from pg_roles where rolname = r.n) then
             execute format('create role %I %s nosuperuser nobypassrls nocreaterole nocreatedb', r.n,
                            case when r.l then 'login' else 'nologin' end);
           end if;
         end loop;
       end $$;
       grant bz_owner to bz_migrator;
       alter role bz_migrator password '${PASSWORD}';
       alter role bz_jobs password '${PASSWORD}';
       create database ${database};`,
    );
    await su(database, `grant create on database ${database} to bz_migrator; grant create on schema public to bz_migrator;`);
    env = {
      BZ_DB_URL_MIGRATOR: urlFor(database, 'bz_migrator'),
      BZ_DB_URL_JOBS: urlFor(database, 'bz_jobs'),
      BZ_DATA_DIR: DATA,
    };
  }, 120_000);
  afterAll(async () => {
    await su(new URL(PG_URL!).pathname.slice(1) || 'postgres', `drop database if exists ${database} with (force)`);
  });

  it('migrate → bootstrap → seed:import 2회(멱등) → audit:verify 0, 변조 시 3', { timeout: 120_000 }, async () => {
    for (const c of ['migrate', 'bootstrap', 'seed:import']) expect((await run(c)).code).toBe(0);
    const m = await run('migrate');
    expect(m.last()).toMatchObject({ applied: [] });
    expect((await run('bootstrap')).last()).toMatchObject({ kmsKeyVersion: { inserted: 0 } });
    expect((await run('seed:import')).last()).toMatchObject({
      templates: { inserted: 0, updated: 0 },
      layouts: { inserted: 0, updated: 0 },
    });
    const T = '00000000-0000-4000-8000-0000000000d4';
    await su(
      database,
      `insert into app.tenant (id, kind, name) values ('${T}', 'solo', 'D');
       select audit.append('${T}'::uuid, 'system', null, 'purge', 'customer', gen_random_uuid(), null, null, null, null, null, null, '{"n": 1}'::jsonb);`,
    );
    expect((await run('audit:verify')).code).toBe(0);
    expect((await run('outbox:dispatch')).code).toBe(0);
    await su(
      database,
      `alter table audit.audit_log disable trigger audit_no_update;
       update audit.audit_log set meta = '{"n": 2}' where chain_id = '${T}';
       alter table audit.audit_log enable trigger audit_no_update;`,
    );
    expect((await run('audit:verify')).code).toBe(3);
  });
});
