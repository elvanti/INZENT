import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';
import { TA, UA1, UA2, UASST } from '../src/fixtures';
import { withTenant, type TenantCtx } from '../src/with-tenant';
import { assertUnprivileged } from './helpers';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

const names = (ctx: TenantCtx) =>
  withTenant(
    t.db,
    ctx,
    async (tx) => {
      await assertUnprivileged(tx);
      const r = await tx.execute<{ name: string }>(sql`select name from app.customer order by name`);
      return r.rows.map((x) => x.name);
    },
    { dbRole: 'bz_app' },
  );

describe('owner_scope (RESTRICTIVE, 테넌트 내부 가시성)', () => {
  it('planner는 자기 고객만', async () => {
    expect(await names({ tenantId: TA, userId: UA1, role: 'planner' })).toEqual(['A-고객1', 'A-고객2']);
    expect(await names({ tenantId: TA, userId: UA2, role: 'planner' })).toEqual(['A-고객3']);
  });

  it('admin은 테넌트 전체', async () => {
    expect(await names({ tenantId: TA, userId: UA2, role: 'admin' })).toEqual(['A-고객1', 'A-고객2', 'A-고객3']);
  });

  it('assistant는 배정된 planner 고객만, 배정 해제 후 0', async () => {
    const asst: TenantCtx = { tenantId: TA, userId: UASST, role: 'assistant' };
    expect(await names(asst)).toEqual(['A-고객1', 'A-고객2']);
    await t.pg.query(`update app.assistant_assignment set revoked_at = now() where assistant_user_id = $1`, [UASST]);
    expect(await names(asst)).toEqual([]);
  });
});
