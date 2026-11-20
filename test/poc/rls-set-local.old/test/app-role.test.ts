import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../src/db';
import { assertAppRole, TenantContextError } from '../src/with-tenant';

// 리뷰 M1: 운영 접속 URL이 실수로 슈퍼유저·BYPASSRLS 역할을 가리키면 RLS가 조용히 꺼진다 → 풀 시작 시 1회 확인.
let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.pg.close();
});

describe('assertAppRole', () => {
  it('슈퍼유저 연결이면 TenantContextError', async () => {
    await expect(assertAppRole(t.db)).rejects.toBeInstanceOf(TenantContextError);
  });

  it('BYPASSRLS 역할이면 TenantContextError', async () => {
    await t.pg.exec(`create role bz_bypass nologin bypassrls`);
    await expect(
      t.db.transaction(async (tx) => {
        await tx.execute(sql`set local role bz_bypass`);
        await assertAppRole(tx);
      }),
    ).rejects.toBeInstanceOf(TenantContextError);
  });

  it('bz_app이면 통과', async () => {
    await t.db.transaction(async (tx) => {
      await tx.execute(sql`set local role bz_app`);
      await expect(assertAppRole(tx)).resolves.toBeUndefined();
    });
  });
});
