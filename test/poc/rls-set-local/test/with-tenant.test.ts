import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';
import { TA, TB, UA1 } from '../src/fixtures';
import { TenantContextError, withTenant, type TenantCtx } from '../src/with-tenant';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

const ctxA: TenantCtx = { tenantId: TA, userId: UA1, role: 'planner' };

describe('withTenant 입력 검증', () => {
  it.each([
    ['빈 tenantId', { ...ctxA, tenantId: '' }],
    ['SQL 조각 tenantId', { ...ctxA, tenantId: "x' or 1=1 --" }],
    ['UUID 아닌 userId', { ...ctxA, userId: 'abc' }],
    ['모르는 role', { ...ctxA, role: 'root' as TenantCtx['role'] }],
  ])('%s → TenantContextError, 트랜잭션을 열지 않는다', async (_n, ctx) => {
    const spy = vi.spyOn(t.db, 'transaction');
    await expect(withTenant(t.db, ctx, async () => 1)).rejects.toBeInstanceOf(TenantContextError);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('withTenant 컨텍스트', () => {
  it('fn 안에서 bz_app 역할과 테넌트·사용자·역할 컨텍스트가 설정된다', async () => {
    const row = await withTenant(
      t.db,
      ctxA,
      async (tx) => {
        const r = await tx.execute<{ u: string; ten: string; uid: string; role: string }>(
          sql`select current_user as u, app.current_tenant()::text as ten, app.current_user_id()::text as uid, app.current_role() as role`,
        );
        return r.rows[0];
      },
      { dbRole: 'bz_app' },
    );
    expect(row).toEqual({ u: 'bz_app', ten: TA, uid: UA1, role: 'planner' });
  });

  it('fn 반환값을 그대로 돌려준다', async () => {
    await expect(withTenant(t.db, ctxA, async () => 'ok')).resolves.toBe('ok');
  });

  it('열린 컨텍스트 안에서 다시 부르면(테넌트 바꿔 끼우기) TenantContextError', async () => {
    await expect(
      withTenant(t.db, ctxA, async (tx) => withTenant(tx, { ...ctxA, tenantId: TB }, async () => 1)),
    ).rejects.toBeInstanceOf(TenantContextError);
  });
});
