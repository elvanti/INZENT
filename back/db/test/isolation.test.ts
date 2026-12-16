import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, SEED_M2, TA, TB } from './fixtures-m2';
import { SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { SEED_M5 } from './fixtures-m5';
import { SEED_M6 } from './fixtures-m6';
import { SEED_M8 } from './fixtures-m8';
import { SEED_M9 } from './fixtures-m9';
import { SEED_M10 } from './fixtures-m10';

// schema §4-2: 테넌트 격리 자동 테스트. tenant_id 보유 테이블을 카탈로그에서 모아 전부 검사한다(누락 방지).
let t: TestDb;
let tables: string[];
/** bz_app이 tenant_id 열을 아예 읽을 수 없는(SELECT GRANT 없음) 테이블 = 행이 새지 않는다. 명시 목록과 같아야 한다. */
const NO_APP_SELECT = [
  'app.consultation_reminder',
  'app.outbox_event', 'app.tenant_counter', 'app.totp_reset_ticket', 'app.unclaimed_relay'];
let unreadable: string[];
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
  await t.pg.exec(SEED_M4);
  await t.pg.exec(SEED_M5);
  await t.pg.exec(SEED_M6);
  await t.pg.exec(SEED_M8);
  await t.pg.exec(SEED_M9);
  await t.pg.exec(SEED_M10);
  tables = (
    await t.pg.query<{ t: string }>(
      `select format('%I.%I', n.nspname, c.relname) t from pg_attribute a
         join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where a.attname = 'tenant_id' and not a.attisdropped and c.relkind in ('r','p')
          and n.nspname in ('app','audit') order by 1`,
    )
  ).rows.map((r) => r.t);
  unreadable = (
    await t.pg.query<{ t: string }>(
      `select x t from unnest($1::text[]) x where not has_column_privilege('bz_app', x, 'tenant_id', 'SELECT') order by 1`,
      [tables],
    )
  ).rows.map((r) => r.t);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

describe('테넌트 격리 (자동 수집)', () => {
  it('수집 대상이 있다', () => {
    expect(tables.length).toBeGreaterThanOrEqual(5);
  });

  it('bz_app이 읽을 수 없는 테이블은 명시 목록과 같다(그 외에는 아래에서 행 단위로 검사)', () => {
    expect(unreadable).toEqual(NO_APP_SELECT);
  });

  it('모든 대상 테이블에 A·B 시드 행이 있다(새 테이블은 시드를 추가해야 이 테스트가 통과)', SLOW, async () => {
    for (const tb of tables) {
      const r = await t.pg.query<{ a: number; b: number }>(
        `select count(*) filter (where tenant_id = $1)::int a, count(*) filter (where tenant_id = $2)::int b from ${tb}`,
        [TA, TB],
      );
      expect({ tb, ...r.rows[0] }).toEqual({ tb, a: expect.any(Number), b: expect.any(Number) });
      expect([tb, r.rows[0]!.a > 0 && r.rows[0]!.b > 0]).toEqual([tb, true]);
    }
  });

  it('모든 대상 테이블에 current_tenant()를 USING·WITH CHECK에 쓰는 permissive 정책이 있다', SLOW, async () => {
    for (const tb of tables) {
      const [schema, name] = tb.split('.');
      const r = await t.pg.query<{ n: number }>(
        `select count(*)::int n from pg_policies where schemaname = $1 and tablename = $2 and permissive = 'PERMISSIVE'
           and cmd = 'ALL' and qual like '%app.current_tenant()%' and with_check like '%app.current_tenant()%'`,
        [schema, name],
      );
      expect([tb, r.rows[0]!.n]).toEqual([tb, 1]);
    }
  });

  it('A 컨텍스트(bz_app, admin)에서 모든 대상 테이블의 B 행은 0행', SLOW, async () => {
    const leaks = await inTenant(t.db, ctx(TA, AA, 'admin'), async (tx) => {
      const out: string[] = [];
      for (const tb of tables.filter((x) => !unreadable.includes(x))) {
        const r = await tx.execute<{ n: number }>(sql.raw(`select count(*)::int n from ${tb} where tenant_id = '${TB}'`));
        if (r.rows[0]!.n !== 0) out.push(tb);
      }
      return out;
    });
    expect(leaks).toEqual([]);
  });

  it('명시적 예외(D-026, §4-2): B에도 소속이면 본인 B 멤버십·B 테넌트 id·name만 보이고 나머지 B 행은 0행', SLOW, async () => {
    await t.pg.query(
      `insert into app.membership (tenant_id, user_id, role, status, joined_at) values ($1, $2, 'planner', 'active', now())`,
      [TB, AA],
    );
    try {
      const got = await inTenant(t.db, ctx(TA, AA, 'admin'), async (tx) => {
        const leaks: string[] = [];
        for (const tb of tables.filter((x) => !unreadable.includes(x))) {
          // 허용 목록: membership의 본인 행만 예외
          const extra = tb === 'app.membership' ? ` and user_id <> '${AA}'` : '';
          const r = await tx.execute<{ n: number }>(sql.raw(`select count(*)::int n from ${tb} where tenant_id = '${TB}'${extra}`));
          if (r.rows[0]!.n !== 0) leaks.push(tb);
        }
        const own = await tx.execute<{ user_id: string }>(sql.raw(`select user_id from app.membership where tenant_id = '${TB}'`));
        const ten = await tx.execute<{ id: string; name: string }>(sql.raw(`select id, name from app.tenant where id = '${TB}'`));
        return { leaks, own: own.rows.map((r) => r.user_id), ten: ten.rows };
      });
      expect(got).toEqual({ leaks: [], own: [AA], ten: [{ id: TB, name: 'B 개인' }] });
    } finally {
      await t.pg.query(`delete from app.membership where tenant_id = $1 and user_id = $2`, [TB, AA]);
    }
  });
});
