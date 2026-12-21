import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, OA, PA, SEED_M2 } from './fixtures-m2';
import { invariantViolations } from './invariants';

// 0089: 소셜 로그인 연동(본인만 붙이고 떼고 본다, 같은 업체 계정은 한 사람에게만, 로그인 전 조회는 DEFINER 함수로만)
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const link = (user: string, owner: string, provider: string, subject: string) =>
  asUser(t.db, user, (tx) =>
    tx.execute(sql`insert into app.user_identity (user_id, provider, subject, email)
                   values (${owner}, ${provider}, ${subject}, 'someone@example.test')`),
  );
const lookup = (provider: string, subject: string, email: string | null) =>
  asRole(t.db, 'bz_app', async (tx) =>
    (await tx.execute(sql`select * from app.auth_identity_lookup(${provider}, ${subject}, ${email}::citext)`)).rows[0],
  );

describe('0089 소셜 로그인 연동', () => {
  it('본인만 붙이고 본다(남의 계정에 붙이지 못하고 남의 연동을 읽지 못한다)', SLOW, async () => {
    await link(PA, PA, 'naver', 'naver-pa');
    await expectPgError(link(PA, OA, 'kakao', 'kakao-x'), '42501');
    const seen = (u: string) =>
      asUser(t.db, u, async (tx) => (await tx.execute(sql`select provider from app.user_identity`)).rows.length);
    expect(await seen(PA)).toBe(1);
    expect(await seen(OA)).toBe(0);
  });

  it('같은 업체 계정은 한 사람에게만, 한 사람은 업체마다 하나만', SLOW, async () => {
    await expectPgError(link(OA, OA, 'naver', 'naver-pa'), '23505');
    await expectPgError(link(PA, PA, 'naver', 'naver-other'), '23505');
    await expectPgError(link(OA, OA, 'facebook', 'fb-1'), '23514');
  });

  it('앱은 subject 칸을 읽지 못한다(조회는 함수로만)', SLOW, async () => {
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`select subject from app.user_identity`)),
      '42501',
    );
  });

  it('로그인 조회: 연동된 계정, 없으면 이메일 가입 여부만', SLOW, async () => {
    expect(await lookup('naver', 'naver-pa', null)).toMatchObject({ user_id: PA, totp_enabled: false, email_taken: false });
    expect(await lookup('kakao', 'nobody', 'pa@x.com')).toMatchObject({ user_id: null, email_taken: true });
    expect(await lookup('kakao', 'nobody', 'new@example.test')).toMatchObject({ user_id: null, email_taken: false });
    // 본인 문맥 안에서는 부르지 못한다(로그인 전 전용)
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.auth_identity_lookup('naver', 'naver-pa', null)`)),
      'P0001',
    );
  });

  it('본인은 연동을 뗄 수 있다', SLOW, async () => {
    await asUser(t.db, PA, (tx) => tx.execute(sql`delete from app.user_identity where provider = 'naver'`));
    expect(await lookup('naver', 'naver-pa', null)).toMatchObject({ user_id: null });
  });

  it('불변식', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
