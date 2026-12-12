import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';
import { AA, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';

// 0068: 지금까지 만든 계정(테스트 계정)에 쿠폰을 사람마다 10만 장 넣는다(일회성). 운영처럼 소유자 역할(bz_owner)로,
// membership FORCE RLS 가 걸린 채 시작해 돌린다(슈퍼유저로 돌면 RLS 를 건너뛰어 이 경로를 못 본다).
const all = loadMigrations(MIGRATIONS_DIR);
const m0068 = all.find((m) => m.id === '0068')!;
const OP = '00000000-0000-4000-8000-00000000009a';

const setup = async (withOperator: boolean) => {
  const t = await emptyDb();
  await migrate(
    t.pg,
    all.filter((m) => m.id < '0068'),
  );
  await t.pg.exec(SEED_M2);
  if (withOperator)
    await t.pg.query(
      `insert into app.operator_account (id, email, name, status, password_hash, totp_secret_enc)
       values ($1, 'op@example.com', '운영', 'active', 'h', '\\x01')`,
      [OP],
    );
  // 잠긴 사용자는 받을 수 없다(coupon_grant 가 거절) → 그 사람만 건너뛴다
  await t.pg.query(`update app.app_user set status = 'locked' where id = $1`, [OB]);
  await t.pg.exec(`begin; set local role bz_owner; ${m0068.sql}; commit;`);
  return t;
};
const balances = async (t: TestDb) =>
  Object.fromEntries(
    (
      await t.pg.query<{ u: string; b: number }>(
        `select user_id u, balance b from app.coupon_wallet where user_id is not null order by user_id`,
      )
    ).rows.map((r) => [r.u, r.b]),
  );

describe('0068 테스트 계정 쿠폰', () => {
  let t: TestDb;
  let none: TestDb;
  beforeAll(async () => {
    t = await setup(true);
    none = await setup(false);
  }, 180_000);
  afterAll(async () => {
    await t.pg.close();
    await none.pg.close();
  });

  it('쿠폰을 가질 수 있는 활성 구성원에게 10만 장, 보조자·잠긴 사용자는 없음', SLOW, async () => {
    expect(await balances(t)).toEqual({ [OA]: 100_000, [AA]: 100_000, [PA]: 100_000 });
    const b = await balances(t);
    expect(b[SA]).toBeUndefined();
    expect(b[OB]).toBeUndefined();
  });

  it('운영자 지급으로 원장·감사가 남는다(1만 장 × 10번)', SLOW, async () => {
    const r = await t.pg.query<{ n: number; total: number; memo: string }>(
      `select count(*)::int n, sum(delta)::int total, min(memo) memo from app.coupon_ledger
        where tenant_id = $1 and kind = 'grant' and operator_id = $2`,
      [TA, OP],
    );
    expect(r.rows[0]).toEqual({ n: 30, total: 300_000, memo: '테스트 계정 무제한(2026-12-12)' });
    const a = await t.pg.query<{ n: number }>(
      `select count(*)::int n from audit.audit_log where action = 'coupon_grant' and tenant_id = $1`,
      [TA],
    );
    expect(a.rows[0]!.n).toBe(30);
    expect((await t.pg.query(`select 1 from app.coupon_wallet where tenant_id = $1`, [TB])).rows).toEqual([]);
  });

  it('membership FORCE RLS 가 되돌아와 있다', SLOW, async () => {
    const r = await t.pg.query<{ f: boolean }>(`select relforcerowsecurity f from pg_class where relname = 'membership'`);
    expect(r.rows[0]!.f).toBe(true);
  });

  it('운영자 계정이 없으면 아무것도 넣지 않는다', SLOW, async () => {
    expect(await balances(none)).toEqual({});
  });
});
