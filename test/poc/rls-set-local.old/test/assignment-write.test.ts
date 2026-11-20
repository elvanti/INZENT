import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';
import { TA, UA1, UA2, UASST } from '../src/fixtures';
import { withTenant, type TenantCtx } from '../src/with-tenant';
import { assertUnprivileged, expectPgError } from './helpers';

// 리뷰 I1: assistant_assignment 쓰기를 owner/admin으로 제한하지 않으면 보조가 스스로 배정해 다른 설계사 고객을 본다.
let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

const run = <T>(ctx: TenantCtx, fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(t.db, ctx, async (tx) => (await assertUnprivileged(tx), fn(tx)), { dbRole: 'bz_app' });
const asst: TenantCtx = { tenantId: TA, userId: UASST, role: 'assistant' };
const planner: TenantCtx = { tenantId: TA, userId: UA1, role: 'planner' };
const admin: TenantCtx = { tenantId: TA, userId: UA1, role: 'admin' };
const selfAssignToUA2 = sql`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id)
                            values (${TA}, ${UASST}, ${UA2})`;

describe('assistant_assignment 쓰기는 owner/admin만', () => {
  it('assistant 자기 배정 INSERT → RLS 오류', async () => {
    await expectPgError(run(asst, (tx) => tx.execute(selfAssignToUA2)), '42501');
  });

  it('planner INSERT → RLS 오류', async () => {
    await expectPgError(run(planner, (tx) => tx.execute(selfAssignToUA2)), '42501');
  });

  it('해제된 assistant가 revoked_at을 되돌리는 UPDATE → 0행, 해제 유지', async () => {
    await t.pg.query(`update app.assistant_assignment set revoked_at = now() where assistant_user_id = $1`, [UASST]);
    const r = await run(asst, (tx) => tx.execute(sql`update app.assistant_assignment set revoked_at = null`));
    expect(r.affectedRows).toBe(0);
    const left = await t.pg.query<{ n: number }>(`select count(*)::int n from app.assistant_assignment where revoked_at is null`);
    expect(left.rows[0]!.n).toBe(0);
  });

  it('assistant DELETE → 0행', async () => {
    const r = await run(asst, (tx) => tx.execute(sql`delete from app.assistant_assignment`));
    expect(r.affectedRows).toBe(0);
  });

  it('admin은 배정을 추가할 수 있고 assistant가 그 고객을 보게 된다', async () => {
    await run(admin, (tx) => tx.execute(selfAssignToUA2));
    const names = await run(asst, async (tx) =>
      (await tx.execute<{ name: string }>(sql`select name from app.customer order by name`)).rows.map((x) => x.name),
    );
    expect(names).toEqual(['A-고객3']);
  });
});
