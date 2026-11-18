import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser } from './fixtures-m2';

// 0012: 첫 기기 등록(키 없는 사용자만)·키 설정 확인·세션 기기 연결
let t: TestDb;
let U: string;
let V: string;
const ARGON = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA';
const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
beforeAll(async () => {
  t = await freshDb();
  const su = (email: string) =>
    asRole(t.db, 'bz_app', async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.signup_solo(${email}, ${ARGON}, 'n')`)).rows[0]!.user_id);
  U = await su('u@d.com');
  V = await su('v@d.com');
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const setup = (user: string, key: Uint8Array, alg = 'hpke-p256-sha256-aes256gcm') =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ id: string }>(sql`select app.device_first_setup(${key}::bytea, ${alg}, 'browser', '내 PC', true) id`)).rows[0]!.id,
  );

describe('첫 기기 등록', () => {
  let dev: string;
  it('키 없는 본인: 세대 1 + active 기기, 지문은 DB가 계산', SLOW, async () => {
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.key_setup_ack()`)), 'P0001'); // 기기 전에는 확인 불가
    dev = await setup(U, pk(1));
    const r = await t.pg.query<{ status: string; generation: number; fp_ok: boolean; g: string }>(
      `select d.status, d.generation, d.public_key_sha256 = sha256(d.public_key) fp_ok, g.status g
         from app.device_key d join app.key_generation g on g.user_id = d.user_id and g.generation = d.generation where d.id = $1`,
      [dev],
    );
    expect(r.rows[0]).toEqual({ status: 'active', generation: 1, fp_ok: true, g: 'active' });
  });

  it('두 번째 기기는 이 경로로 못 만든다(승인 경로 전용), 잘못된 공개키·알고리즘 거부', SLOW, async () => {
    await expectPgError(setup(U, pk(2)), 'P0001');
    await expectPgError(setup(V, new Uint8Array(33).fill(2)), 'P0001');
    await expectPgError(setup(V, pk(3), 'hpke-x25519-sha256-aes256gcm'), 'P0001');
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.device_first_setup(${pk(4)}::bytea, 'hpke-p256-sha256-aes256gcm', 'browser', 'x', true)`)), 'P0001'); // 컨텍스트 없음
  });

  it('키 설정 확인은 active 기기가 있으면 기록, 세션 연결은 본인 active 기기·본인 세션만', SLOW, async () => {
    const at = await asUser(t.db, U, async (tx) => (await tx.execute<{ at: string }>(sql`select app.key_setup_ack()::text at`)).rows[0]!.at);
    expect(at).toBeTruthy();
    const sid = await asRole(t.db, 'bz_app', async (tx) =>
      (await tx.execute<{ s: string }>(sql`select session_id s from app.auth_session_create(${U}, ${new Uint8Array(32).fill(7)}::bytea, null, null, null)`)).rows[0]!.s,
    );
    await asUser(t.db, U, (tx) => tx.execute(sql`select app.auth_session_bind_device(${sid}, ${dev})`));
    expect((await t.pg.query<{ d: string }>(`select device_key_id::text d from app.auth_session where id = $1`, [sid])).rows[0]!.d).toBe(dev);
    const vdev = await setup(V, pk(5));
    await expectPgError(asUser(t.db, U, (tx) => tx.execute(sql`select app.auth_session_bind_device(${sid}, ${vdev})`)), 'P0001');
    await expectPgError(asUser(t.db, V, (tx) => tx.execute(sql`select app.auth_session_bind_device(${sid}, ${vdev})`)), 'P0001');
  });
});
