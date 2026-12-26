import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, PA, SEED_M2 } from './fixtures-m2';
import { invariantViolations } from './invariants';

// 0090: 소셜 로그인 업체에 Apple 을 더했다. 연동·조회 규칙은 0089 그대로, 모르는 업체는 여전히 거절
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const link = (provider: string, subject: string) =>
  asUser(t.db, PA, (tx) =>
    tx.execute(sql`insert into app.user_identity (user_id, provider, subject, email)
                   values (${PA}, ${provider}, ${subject}, 'someone@example.test')`),
  );

describe('0090 Apple 소셜 로그인', () => {
  it('Apple 계정을 붙이고 로그인 조회로 찾는다', SLOW, async () => {
    await link('apple', '001234.abcdef.0123');
    const row = await asRole(t.db, 'bz_app', async (tx) =>
      (await tx.execute(sql`select * from app.auth_identity_lookup('apple', '001234.abcdef.0123', null)`)).rows[0],
    );
    expect(row).toMatchObject({ user_id: PA, totp_enabled: false });
  });

  it('목록에 없는 업체는 그대로 거절', SLOW, async () => {
    await expectPgError(link('facebook', 'fb-1'), '23514');
  });

  it('불변식', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
