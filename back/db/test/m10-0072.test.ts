import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, expectPgError, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { CA1, SEED_M3 } from './fixtures-m3';
import { invariantViolations } from './invariants';

// 0072: 개발자 계정(fillingone@naver.com, 여기서는 OB)과 나머지 계정 정리(관리자·팀장·여분 대표 → 설계사, 쿠폰 0장).
// 운영처럼 bz_owner 구성원인 마이그레이터 역할로, FORCE RLS 가 걸린 채 시작해 돌린다(슈퍼유저로 돌면 RLS·구성원 검사를 건너뛴다).
const all = loadMigrations(MIGRATIONS_DIR);
const m0072 = all.find((m) => m.id === '0072')!;
/** 0071 까지 올리고 시드·쿠폰·열린 링크를 넣은 뒤 0072 를 마이그레이터 역할로 돌린다. dev = 개발자 이메일을 줄지 */
const setup = async (dev: boolean) => {
  const t = await emptyDb();
  await migrate(
    t.pg,
    all.filter((m) => m.id < '0072'),
  );
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
  if (dev) await t.pg.query(`update app.app_user set email = 'FillingOne@naver.com' where id = $1`, [OB]);
  // TA 에 대표가 둘(SA 를 나중에 들어온 대표로)
  await t.pg.query(
    `update app.membership set role = 'owner', joined_at = now() + interval '1 hour' where tenant_id = $1 and user_id = $2`,
    [TA, SA],
  );
  await t.pg.query(
    `insert into app.coupon_wallet (tenant_id, user_id, balance) values
       ($1, $3, 100), ($1, $4, 100), ($1, $5, 100), ($1, null, 50), ($2, $6, 100), ($2, null, 20)`,
    [TA, TB, OA, AA, PA, OB],
  );
  // PA 의 열린 링크 1개(쿠폰 1장이 잡혀 있다)
  await t.pg.query(
    `insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
     values ($1, $2, sha256('0072'), now() + interval '3 days', $3)`,
    [TA, CA1, PA],
  );
  // 실제 배포처럼 bz_owner 구성원인 마이그레이터 LOGIN 역할로 돌린다(current_user 가 bz_owner 가 아니다)
  await t.pg.exec(`create role mig_0072 login in role bz_owner`);
  await t.pg.exec(`begin; set local role mig_0072; ${m0072.sql}; commit;`);
  await t.pg.exec(`drop role mig_0072`); // 불변 조건 검사는 bz_owner 구성원을 허용하지 않는다
  return t;
};
let t: TestDb;
let noDev: TestDb;
beforeAll(async () => {
  t = await setup(true);
  noDev = await setup(false);
}, 240_000);
afterAll(async () => {
  await t.pg.close();
  await noDev.pg.close();
});

const app = <T>(tenant: string, user: string, role: string, fn: Parameters<typeof inTenant<T>>[2]) =>
  inTenant(t.db, ctx(tenant, user, role as never), fn);
const balance = async (tenant: string, user: string | null, db: TestDb = t) =>
  (
    await db.pg.query<{ b: number }>(
      `select balance b from app.coupon_wallet where tenant_id = $1 and user_id is not distinct from $2`,
      [tenant, user],
    )
  ).rows[0]?.b;

describe('0072 개발자 계정·나머지 계정 정리', () => {
  it('DB 불변 조건(RLS FORCE·소유자·PUBLIC 실행 없음)을 지킨다', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('개발자 표시는 그 이메일 하나(대소문자 무시)', SLOW, async () => {
    const r = await t.pg.query<{ id: string }>(`select id from app.app_user where developer`);
    expect(r.rows.map((x) => x.id)).toEqual([OB]);
  });

  it('관리자·여분 대표는 설계사로, 먼저 들어온 대표 한 명과 개발자는 그대로', SLOW, async () => {
    const r = await t.pg.query<{ t: string; u: string; role: string }>(
      `select tenant_id t, user_id u, role::text from app.membership order by tenant_id, user_id`,
    );
    const role = Object.fromEntries(r.rows.map((x) => [`${x.t}/${x.u}`, x.role]));
    expect(role[`${TA}/${OA}`]).toBe('owner');
    expect(role[`${TA}/${AA}`]).toBe('planner');
    expect(role[`${TA}/${PA}`]).toBe('planner');
    expect(role[`${TA}/${SA}`]).toBe('planner');
    expect(role[`${TB}/${OB}`]).toBe('owner');
    const o = await t.pg.query<{ n: number }>(`select count(*)::int n from app.tenant_officer where tenant_id = $1`, [TA]);
    expect(o.rows[0]!.n).toBe(1); // 직책 거울도 따라간다(대표 OA 만)
  });

  it('쿠폰은 0장(열린 링크에 잡힌 몫만 남김), 개발자 몫과 개발자가 대표인 조직 공용분은 그대로', SLOW, async () => {
    expect(await balance(TA, OA)).toBe(0);
    expect(await balance(TA, AA)).toBe(0);
    expect(await balance(TA, PA)).toBe(1);
    expect(await balance(TA, null)).toBe(0);
    expect(await balance(TB, OB)).toBe(100);
    expect(await balance(TB, null)).toBe(20);
    const l = await t.pg.query<{ n: number; total: number }>(
      `select count(*)::int n, sum(delta)::int total from app.coupon_ledger where kind = 'reset' and memo is not null`,
    );
    expect(l.rows[0]).toEqual({ n: 4, total: -349 });
  });

  it('개발자 계정이 없으면 개발자 예외 없이 모두(조직 공용분 포함) 정리한다', SLOW, async () => {
    expect(await balance(TB, OB, noDev)).toBe(0);
    expect(await balance(TB, null, noDev)).toBe(0);
    expect(await balance(TA, null, noDev)).toBe(0);
    expect(await balance(TA, PA, noDev)).toBe(1);
  });

  it('개발자만 다른 계정을 찾아 쿠폰을 보낸다(원장 dev_grant·받는 테넌트 감사, 부른 사람 컨텍스트는 그대로)', SLOW, async () => {
    const found = await app(TB, OB, 'owner', async (tx) =>
      (await tx.execute<{ tenant_id: string; user_id: string; role: string; user_balance: number }>(
        sql`select tenant_id, user_id, role, user_balance from app.coupon_dev_lookup(' PA@x.com ')`,
      )).rows,
    );
    expect(found).toEqual([{ tenant_id: TA, user_id: PA, role: 'planner', user_balance: 1 }]);
    const r = await app(TB, OB, 'owner', async (tx) => {
      const b = (await tx.execute<{ b: number }>(sql`select app.coupon_dev_grant(${TA}, ${PA}, 5, '시험') b`)).rows[0]!.b;
      const c = (await tx.execute<{ t: string; u: string; r: string }>(
        sql`select app.current_tenant()::text t, app.current_user_id()::text u, app.current_role() r`,
      )).rows[0]!;
      return { b, c };
    });
    expect(r).toEqual({ b: 6, c: { t: TB, u: OB, r: 'owner' } });
    const l = await t.pg.query<{ kind: string; delta: number; actor: string }>(
      `select kind, delta, actor_user_id actor from app.coupon_ledger where tenant_id = $1 order by id desc limit 1`,
      [TA],
    );
    expect(l.rows[0]).toEqual({ kind: 'dev_grant', delta: 5, actor: OB });
    const a = await t.pg.query<{ n: number }>(
      `select count(*)::int n from audit.audit_log where action = 'coupon_dev_grant' and tenant_id = $1 and actor_id = $2`,
      [TA, OB],
    );
    expect(a.rows[0]!.n).toBe(1);
  });

  it('개발자가 아니면 찾지도 보내지도 못하고, 보조자에게는 못 보낸다', SLOW, async () => {
    await expectPgError(
      app(TA, PA, 'planner', (tx) => tx.execute(sql`select * from app.coupon_dev_lookup('ob@x.com')`)),
      '42501',
    );
    await expectPgError(
      app(TA, OA, 'owner', (tx) => tx.execute(sql`select app.coupon_dev_grant(${TA}, ${PA}, 1, null)`)),
      '42501',
    );
    await t.pg.query(`update app.membership set role = 'assistant' where tenant_id = $1 and user_id = $2`, [TA, SA]);
    await expectPgError(
      app(TB, OB, 'owner', (tx) => tx.execute(sql`select app.coupon_dev_grant(${TA}, ${SA}, 1, null)`)),
      'IZC02',
    );
    await expectPgError(
      app(TB, OB, 'owner', (tx) => tx.execute(sql`select app.coupon_dev_grant(${TA}, ${PA}, 0, null)`)),
      'P0001',
    );
  });

  it('테스트 충전은 개발자만', SLOW, async () => {
    await expectPgError(
      app(TA, PA, 'planner', (tx) => tx.execute(sql`select app.coupon_test_charge(1)`)),
      '42501',
    );
    const b = await app(TB, OB, 'owner', async (tx) => (await tx.execute<{ b: number }>(sql`select app.coupon_test_charge(1) b`)).rows[0]!.b);
    expect(b).toBe(101);
  });
});
