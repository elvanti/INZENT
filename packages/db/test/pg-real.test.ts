import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertAppRole, TenantContextError, withTenant } from '../src/tenant';
import { freshDb, PG_URL, pgUrlFor, REAL_PG, SLOW, type TestDb } from './harness';
import { AA, PA, SEED_M2, TA, TB } from './fixtures-m2';
import { SEED_M3 } from './fixtures-m3';

// TASK-004d(D-025): 실제 PostgreSQL에서만 확인할 수 있는 것. BZ_PG_URL이 있을 때(CI postgres:17 잡)만 돈다.
// ① 앱 역할 LOGIN 연결로 테스트  ② 풀(2연결) 재사용 시 컨텍스트 누수 없음  ③ 슈퍼유저 세션 SET ROLE 거부  ④ 서버 버전 17
// 나머지 packages/db 테스트 전체도 같은 잡에서 실 PG로 돈다(harness.ts 실 PG 모드).
const PASSWORD = 'bz_ci_only';
let t: TestDb;
let appPool: pg.Pool;
let superPool: pg.Pool;
let database: string;

describe.skipIf(!REAL_PG)('실 PostgreSQL (TASK-004d)', () => {
  beforeAll(async () => {
    t = await freshDb();
    await t.pg.exec(SEED_M2);
    await t.pg.exec(SEED_M3);
    database = (await t.pg.query<{ d: string }>('select current_database() d')).rows[0]!.d;
    // CI 전용 비밀번호(역할은 M0이 LOGIN으로 만들고 비밀번호는 두지 않는다 — DB1). 운영은 시크릿으로 주입.
    await t.pg.exec(`alter role bz_app password '${PASSWORD}'`);
    const url = new URL(pgUrlFor(PG_URL!, database));
    url.username = 'bz_app';
    url.password = PASSWORD;
    appPool = new pg.Pool({ connectionString: url.toString(), max: 2 });
    superPool = new pg.Pool({ connectionString: pgUrlFor(PG_URL!, database), max: 1 });
    for (const p of [appPool, superPool]) p.on('error', () => undefined); // 정리 때 강제 종료(57P01) 흡수
  }, 120_000);
  afterAll(async () => {
    await appPool?.end();
    await superPool?.end();
    await t?.pg.close();
  });

  it('④ 서버 버전은 17', SLOW, async () => {
    const r = await t.pg.query<{ v: string; n: string }>(`select version() v, current_setting('server_version_num') n`);
    console.log(`[TASK-004d] ${r.rows[0]!.v}`);
    expect(Number(r.rows[0]!.n)).toBeGreaterThanOrEqual(170000);
    expect(Number(r.rows[0]!.n)).toBeLessThan(180000);
  });

  it('① bz_app LOGIN 연결: assertAppRole 통과, session_user = current_user = bz_app', SLOW, async () => {
    const db = drizzle({ client: appPool });
    await expect(assertAppRole(db)).resolves.toBeUndefined();
    const r = await appPool.query<{ s: string; c: string }>('select session_user::text s, current_user::text c');
    expect(r.rows[0]).toEqual({ s: 'bz_app', c: 'bz_app' });
  });

  it('① bz_app LOGIN 연결로 테넌트 격리: A 컨텍스트에서 B 행 0, A 행은 보인다', SLOW, async () => {
    const db = drizzle({ client: appPool });
    const tables = (
      await t.pg.query<{ t: string }>(
        `select format('%I.%I', n.nspname, c.relname) t from pg_attribute a join pg_class c on c.oid = a.attrelid
           join pg_namespace n on n.oid = c.relnamespace
          where a.attname = 'tenant_id' and not a.attisdropped and c.relkind in ('r','p') and n.nspname in ('app','audit')
            and has_column_privilege('bz_app', c.oid, a.attnum, 'SELECT') order by 1`,
      )
    ).rows.map((r) => r.t);
    expect(tables.length).toBeGreaterThan(10);
    const got = await withTenant(db, { tenantId: TA, userId: AA, role: 'admin' }, async (tx) => {
      const leaks: string[] = [];
      for (const tb of tables) {
        const r = await tx.execute<{ n: number }>(sql.raw(`select count(*)::int n from ${tb} where tenant_id = '${TB}'`));
        if (r.rows[0]!.n !== 0) leaks.push(tb);
      }
      const own = await tx.execute<{ n: number }>(sql`select count(*)::int n from app.customer`);
      return { leaks, own: own.rows[0]!.n };
    });
    expect(got.leaks).toEqual([]);
    expect(got.own).toBeGreaterThan(0);
  });

  it('② 풀 2연결: 커밋·롤백·SQL 오류 뒤 재사용해도 app.tenant_id·user_id·role이 남지 않는다', SLOW, async () => {
    const db = drizzle({ client: appPool });
    const ctx = { tenantId: TA, userId: PA, role: 'planner' as const };
    const runs = [
      withTenant(db, ctx, async (tx) => tx.execute(sql`select 1`)),
      withTenant(db, ctx, async () => {
        throw new Error('rollback me');
      }).catch(() => 'rolled back'),
      withTenant(db, ctx, async (tx) => tx.execute(sql`select 1/0`)).catch(() => 'sql error'),
      withTenant(db, ctx, async (tx) => tx.execute(sql`select 1`)),
    ];
    await Promise.all(runs);
    // 두 연결을 동시에 잡아 각각 확인(한 연결만 보는 일이 없게)
    const [c1, c2] = await Promise.all([appPool.connect(), appPool.connect()]);
    try {
      const pids = new Set<number>();
      for (const c of [c1!, c2!]) {
        const r = await c.query<{ pid: number; t: string | null; u: string | null; r: string | null }>(
          `select pg_backend_pid() pid, current_setting('app.tenant_id', true) t, current_setting('app.user_id', true) u,
                  current_setting('app.role', true) r`,
        );
        const row = r.rows[0]!;
        pids.add(row.pid);
        expect([row.t ?? '', row.u ?? '', row.r ?? '']).toEqual(['', '', '']);
      }
      expect(pids.size).toBe(2);
    } finally {
      c1!.release();
      c2!.release();
    }
    // 같은 풀로 다음 요청은 정상 동작
    const n = await withTenant(db, ctx, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int n from app.customer`)).rows[0]!.n);
    expect(n).toBeGreaterThan(0);
  });

  it('③ 슈퍼유저 세션은 SET ROLE bz_app 해도 assertAppRole이 거부한다(RESET ROLE 복귀 경로 차단)', SLOW, async () => {
    const c = await superPool.connect();
    try {
      await c.query('set role bz_app');
      const r = await c.query<{ s: string; u: string }>('select session_user::text s, current_user::text u');
      expect(r.rows[0]!.u).toBe('bz_app');
      await expect(assertAppRole(drizzle({ client: c }))).rejects.toBeInstanceOf(TenantContextError);
      await c.query('reset role');
      await expect(assertAppRole(drizzle({ client: c }))).rejects.toBeInstanceOf(TenantContextError);
    } finally {
      c.release(true);
    }
  });
});
