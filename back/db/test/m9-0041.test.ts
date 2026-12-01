import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';
import { PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, CAO, SEED_M3 } from './fixtures-m3';

// 0041: 운영처럼 소유자 역할(bz_owner)로 적용했을 때의 채우기, 운영자 감사 열람 차단, 옛 세션 수명(절대 상한 7일)
let t: TestDb;
const all = loadMigrations(MIGRATIONS_DIR);
const m0041 = all.find((m) => m.id === '0041')!;

beforeAll(async () => {
  t = await emptyDb();
  await migrate(t.pg, all.filter((m) => m.id < '0041'));
  for (const s of [SEED_M2, SEED_M3]) await t.pg.exec(s);
  // 0032 채우기가 RLS 에 걸려 비어 있는 운영 상태를 흉내 낸다
  await t.pg.query(`update app.customer set is_driver = true, driving_type = null where id = $1`, [CA1]);
  await t.pg.query(`update app.customer set is_driver = false, driving_type = null where id = $1`, [CA2]);
  await t.pg.query(`update app.customer set is_driver = true, driving_type = 'commercial' where id = $1`, [CAO]);
  await t.pg.exec(`begin; set local role bz_owner; ${m0041.sql}; commit;`);
}, 120_000);
afterAll(async () => {
  await t.pg.close();
});

describe('0041 (소유자 역할 적용)', () => {
  it('비어 있던 운전 구분을 is_driver 로 채우고, 이미 있는 값은 그대로 둔다', SLOW, async () => {
    const r = await t.pg.query<{ id: string; d: string | null }>(`select id, driving_type d from app.customer where id = any($1)`, [[CA1, CA2, CAO]]);
    expect(Object.fromEntries(r.rows.map((x) => [x.id, x.d]))).toEqual({ [CA1]: 'private', [CA2]: 'none', [CAO]: 'commercial' });
    const f = await t.pg.query<{ f: boolean }>(`select relforcerowsecurity f from pg_class where relname = 'customer'`);
    expect(f.rows[0]!.f).toBe(true);
  });

  it('운영자 역할은 테넌트 문맥을 정해도 감사 로그 0행', SLOW, async () => {
    await t.pg.query(`select audit.append($1::uuid, 'user', $2::uuid, 'login', null, null, null, null, null, null, null, null, '{}')`, [TA, PA]);
    await t.pg.exec(`begin; set local role bz_operator; select set_config('app.tenant_id', '${TA}', true);`);
    const c = await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log`);
    await t.pg.exec(`commit`);
    expect(c.rows[0]!.n).toBe(0);
    expect((await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log where tenant_id = $1`, [TA])).rows[0]!.n).toBeGreaterThan(0);
  });

  it('옛 로그인 세션은 7일(절대 상한)을 알리고, 그 뒤에는 살아 있는 세션이 아니다', SLOW, async () => {
    const r = await t.pg.query<{ sid: string; days: number; rdays: number }>(
      `select session_id sid, extract(epoch from session_expires_at - now()) / 86400 days, extract(epoch from refresh_expires_at - now()) / 86400 rdays
         from app.auth_session_create($1, $2, null, null, 'ua')`,
      [PA, Buffer.alloc(32, 9)],
    );
    const s = r.rows[0]!;
    expect(Math.round(s.days)).toBe(7);
    expect(Math.round(s.rdays)).toBe(7);
    await t.pg.query(`update app.auth_session set absolute_expires_at = now() - interval '1 second' where id = $1`, [s.sid]);
    await t.pg.exec(`begin; select set_config('app.user_id', '${PA}', true);`);
    const a = await t.pg.query<{ ok: boolean }>(`select app.auth_session_active($1) ok`, [s.sid]);
    await t.pg.exec(`commit`);
    expect(a.rows[0]!.ok).toBe(false);
  });
});
