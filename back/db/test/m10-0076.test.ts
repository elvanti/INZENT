import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser } from './fixtures-m2';

// 0076: 기기 분실 선언(요청 → 메일 링크 선언 → 24시간 유예 → 취소 또는 마무리 파기 → 첫 기기 재등록)
let t: TestDb;
let U: string;
let V: string;
let dev: string;
const ARGON = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA';
const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
const h = (b: number) => new Uint8Array(32).fill(b);

const setup = (user: string, key: Uint8Array) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ id: string }>(sql`select app.device_first_setup(${key}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'PC', true) id`))
      .rows[0]!.id,
  );
const newSession = async (user: string, b: number) =>
  asRole(t.db, 'bz_app', async (tx) =>
    (await tx.execute<{ s: string }>(sql`select session_id s from app.auth_session_create(${user}, ${h(b)}::bytea, null, null, null)`)).rows[0]!.s,
  );
const bind = (user: string, sid: string, d: string) =>
  asUser(t.db, user, (tx) => tx.execute(sql`select app.auth_session_bind_device(${sid}, ${d})`));
const request = (user: string, b: number) => asUser(t.db, user, (tx) => tx.execute(sql`select app.key_loss_request(${h(b)}::bytea)`));
const declare = (tok: number, cancel: number) =>
  asRole(t.db, 'bz_app', async (tx) =>
    (await tx.execute<{ u: string; until: string }>(
      sql`select loss_user_id u, cooldown_until::text until from app.key_loss_declare(${h(tok)}::bytea, ${h(cancel)}::bytea)`,
    )).rows[0]!,
  );
const cancelByToken = (b: number) => asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.key_loss_cancel_by_token(${h(b)}::bytea)`));
const gen = async (user: string) =>
  (await t.pg.query<{ generation: number; status: string }>(
    `select generation, status from app.key_generation where user_id = $1 order by generation`, [user],
  )).rows;

beforeAll(async () => {
  t = await freshDb();
  const su = (email: string) =>
    asRole(t.db, 'bz_app', async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo(${email}, ${ARGON}, 'n')`)).rows[0]!.user_id);
  U = await su('u@d.com');
  V = await su('v@d.com');
  dev = await setup(U, pk(1));
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

describe('분실 선언 요청·선언', () => {
  it('요청은 본인 컨텍스트·active 세대만, 토큰 표는 앱이 읽지 못한다', SLOW, async () => {
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.key_loss_request(${h(1)}::bytea)`)), 'P0001');
    await expectPgError(request(V, 2), 'P0001'); // 기기(세대) 없음
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.key_loss_request(${new Uint8Array(8)}::bytea)`)), 'P0001');
    await request(U, 3);
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select * from app.key_loss_token`)), '42501');
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.key_loss_cancel_for(${U})`)), '42501');
  });

  it('선언: 컨텍스트 없이 링크 토큰으로 loss_pending, 그 세대 기기 세션 폐기, 유예 중에는 기기를 세션에 못 묶는다', SLOW, async () => {
    const sid = await newSession(U, 10);
    await bind(U, sid, dev);
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select * from app.key_loss_declare(${h(3)}::bytea, ${h(4)}::bytea)`)), 'P0001');
    await expectPgError(declare(99, 4), 'P0001'); // 모르는 토큰
    const r = await declare(3, 4);
    expect(r.u).toBe(U);
    expect(await gen(U)).toEqual([{ generation: 1, status: 'loss_pending' }]);
    const s = (await t.pg.query<{ revoked: boolean; reason: string }>(
      `select revoked_at is not null revoked, revoke_reason reason from app.auth_session where id = $1`, [sid],
    )).rows[0]!;
    expect(s).toEqual({ revoked: true, reason: 'device_revoked' });
    await expectPgError(declare(3, 5), 'P0001'); // 1회용
    const sid2 = await newSession(U, 11);
    await expectPgError(bind(U, sid2, dev), 'P0001');
    // 유예 중 새 기기 등록·첫 기기 재설정도 안 된다
    await expectPgError(setup(U, pk(2)), 'P0001');
    // 유예가 끝나지 않았으면 마무리는 아무것도 하지 않는다
    const f = await asUser(t.db, U, async (tx) => (await tx.execute<{ g: number | null }>(sql`select app.key_loss_finish_self() g`)).rows[0]!.g);
    expect(f).toBeNull();
  });

  it('메일 취소 링크: active로 돌아가고 기기를 다시 묶는다. 링크는 1회용', SLOW, async () => {
    await cancelByToken(4);
    expect(await gen(U)).toEqual([{ generation: 1, status: 'active' }]);
    await expectPgError(cancelByToken(4), 'P0001');
    await bind(U, await newSession(U, 12), dev);
  });

  it('로그인 취소: 본인만, 선언 중일 때만', SLOW, async () => {
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.key_loss_cancel()`)), 'P0001'); // 선언 없음
    await request(U, 5);
    await declare(5, 6);
    await expectPgError(asUser(t.db, V, (tx) => tx.execute(sql`select app.key_loss_cancel()`)), 'P0001');
    await asUser(t.db, U, (tx) => tx.execute(sql`select app.key_loss_cancel()`));
    expect(await gen(U)).toEqual([{ generation: 1, status: 'active' }]);
    await expectPgError(cancelByToken(6), 'P0001'); // 취소하면 남은 취소 링크도 무효
  });

  it('새 요청은 이전 선언 링크를 무효로 한다', SLOW, async () => {
    await request(U, 7);
    await request(U, 8);
    await expectPgError(declare(7, 9), 'P0001');
  });
});

describe('마무리 파기와 재시작', () => {
  it('유예가 끝나면 마무리가 기기를 폐기하고 세대를 shredded로, 그 뒤 첫 기기로 다음 세대를 시작한다', SLOW, async () => {
    await declare(8, 13);
    // 24시간이 지난 것처럼: 전이 트리거가 유예 기한 변경을 막으므로 시험에서만 잠시 끈다
    await t.pg.exec(`alter table app.key_generation disable trigger key_generation_transition;
      update app.key_generation set loss_declared_at = now() - interval '25 hours', loss_cooldown_until = now() - interval '1 hour'
       where user_id = '${U}' and status = 'loss_pending';
      alter table app.key_generation enable trigger key_generation_transition;`);
    const f = await asUser(t.db, U, async (tx) => (await tx.execute<{ g: number | null }>(sql`select app.key_loss_finish_self() g`)).rows[0]!.g);
    expect(f).toBe(1);
    expect(await gen(U)).toEqual([{ generation: 1, status: 'shredded' }]);
    const d = (await t.pg.query<{ status: string; reason: string }>(
      `select status, revoke_reason reason from app.device_key where id = $1`, [dev],
    )).rows[0]!;
    expect(d).toEqual({ status: 'revoked', reason: 'generation_shred' });
    await expectPgError(cancelByToken(13), 'P0001'); // 파기 뒤 취소 링크는 무효
    const next = await setup(U, pk(3));
    expect(await gen(U)).toEqual([
      { generation: 1, status: 'shredded' },
      { generation: 2, status: 'active' },
    ]);
    await bind(U, await newSession(U, 14), next);
  });
});
