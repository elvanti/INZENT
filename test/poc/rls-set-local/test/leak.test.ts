import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';
import { TA, UA1 } from '../src/fixtures';
import { TenantContextError, withTenant, type TenantCtx } from '../src/with-tenant';
import { asAppNoCtx, count } from './helpers';

// PGlite는 연결이 하나다 = 풀이 같은 연결을 다음 요청에 재사용하는 가장 엄격한 경우.
let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

const adminA: TenantCtx = { tenantId: TA, userId: UA1, role: 'admin' };
const nextRequest = () =>
  asAppNoCtx(t.db, async (tx) => {
    const s = await tx.execute<{ t: string | null }>(sql`select current_setting('app.tenant_id', true) as t`);
    return { visible: await count(tx), setting: s.rows[0]!.t };
  });

describe('같은 연결 재사용 시 컨텍스트 누수 없음', () => {
  it('커밋 후', async () => {
    expect(await withTenant(t.db, adminA, (tx) => count(tx), { dbRole: 'bz_app' })).toBe(3);
    expect(await nextRequest()).toEqual({ visible: 0, setting: '' });
  });

  it('fn이 throw해 롤백된 후', async () => {
    await expect(
      withTenant(t.db, adminA, async () => {
        throw new Error('boom');
      }, { dbRole: 'bz_app' }),
    ).rejects.toThrow('boom');
    expect(await nextRequest()).toEqual({ visible: 0, setting: '' });
  });
});

describe('대조(안 B, 금지): 세션 수준 set_config(…, false)', () => {
  it('다음 요청으로 누수되고, withTenant는 오염된 연결을 거부한다', async () => {
    await t.pg.query(
      `select set_config('app.tenant_id', $1, false), set_config('app.user_id', $2, false), set_config('app.role', 'admin', false)`,
      [TA, UA1],
    );
    try {
      expect(await nextRequest()).toEqual({ visible: 3, setting: TA });
      await expect(withTenant(t.db, adminA, async () => 1, { dbRole: 'bz_app' })).rejects.toBeInstanceOf(TenantContextError);
    } finally {
      await t.pg.exec(`reset app.tenant_id; reset app.user_id; reset app.role`);
    }
    expect(await nextRequest()).toEqual({ visible: 0, setting: '' });
  });
});
