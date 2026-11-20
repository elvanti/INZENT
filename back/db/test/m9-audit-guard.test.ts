import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, ctx, inTenant, OA, PA, SEED_M2, TA, TB } from './fixtures-m2';

// 0011: 앱 역할은 자기 컨텍스트 밖의 감사 체인·행위자로 기록할 수 없다.
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const append = (tenant: string | null, actorType: string, actor: string | null) =>
  sql`select audit.append(${tenant}::uuid, ${actorType}, ${actor}::uuid, 'login', null, null, null, null, null, null, null, null, '{}')`;
const planner = ctx(TA, PA, 'planner');

describe('audit.append 호출 범위(0011)', () => {
  it('현재 테넌트·본인으로는 기록된다', SLOW, async () => {
    await inTenant(t.db, planner, (tx) => tx.execute(append(TA, 'user', PA)));
    await inTenant(t.db, planner, (tx) => tx.execute(append(TA, 'system', null)));
  });

  it('다른 테넌트 체인에는 못 쓴다(테넌트 컨텍스트 안·밖 모두)', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(append(TB, 'user', PA))), '42501');
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(append(TA, 'user', PA))), '42501');
  });

  it('사용자 컨텍스트에서 다른 사용자를 행위자로 위조할 수 없다', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(append(TA, 'user', OA))), '42501');
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(append(null, 'user', OA))), '42501');
  });

  it('로그인 전(컨텍스트 없음) 이벤트는 플랫폼 체인(tenant NULL)으로만', SLOW, async () => {
    const asApp = <T>(fn: Parameters<typeof t.db.transaction<T>>[0]) =>
      t.db.transaction(async (tx) => (await tx.execute(sql`set local role bz_app`), fn(tx)));
    await asApp((tx) => tx.execute(append(null, 'user', PA)));
    await expectPgError(asApp((tx) => tx.execute(append(TA, 'user', PA))), '42501');
  });

  it('해시 체인 계산은 그대로(앞 행과 이어짐)', SLOW, async () => {
    const r = await t.pg.query<{ ok: boolean }>(
      `select bool_and(a.prev_hash = b.row_hash) ok from audit.audit_log a join audit.audit_log b
         on a.chain_id = b.chain_id and a.chain_seq = b.chain_seq + 1`,
    );
    expect(r.rows[0]!.ok).toBe(true);
  });
});
