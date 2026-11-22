import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, asUser, ctx, DA1, DA2, DAP, DB1, inTenant, KA, KB, OA, OB, P256, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { CB1 } from './fixtures-m3';
import { encBlob, SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { CLB, SEED_M5 } from './fixtures-m5';
import { SEED_M9 } from './fixtures-m9';

// 0017: 기기 등록·승인(코드·지문·재래핑·활성화 원자성)·상한 3대·폐기 정리·분실 선언 유예·재입력 표시
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5, SEED_M9]) await t.pg.exec(s);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
const h32 = (b: number) => new Uint8Array(32).fill(b);
const sha256 = async (u: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', u));
const planner = ctx(TA, PA, 'planner');
const q1 = async <T>(q: string, p: unknown[] = []) => (await t.pg.query<T>(q, p)).rows[0]!;

type Req = { enrollment_id: string; device_key_id: string; expires_at: string };
const request = (user: string, key: Uint8Array, code: Uint8Array) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<Req>(sql`select * from app.device_enroll_request(${key}::bytea, ${P256}, 'browser', '새 폰', true, ${code}::bytea)`))
      .rows[0]!,
  );
type Ver = { ok: boolean; status: string; remaining_attempts: number; new_device_key_id: string | null; public_key_sha256: Uint8Array | null };
const verify = (user: string, approver: string, code: Uint8Array) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<Ver>(sql`select * from app.device_enroll_verify_code(${approver}, ${code}::bytea)`)).rows[0]!,
  );
const confirm = (user: string, enr: string, approver: string, fp: Uint8Array) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ rewrap_total: number }>(sql`select * from app.device_enroll_confirm(${enr}, ${approver}, ${fp}::bytea)`)).rows[0]!,
  );
const activate = (user: string, enr: string) =>
  asUser(t.db, user, async (tx) => (await tx.execute<{ d: string }>(sql`select app.device_enroll_activate(${enr})::text d`)).rows[0]!.d);
const progress = (user: string, enr: string) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ status: string; rewrap_total: number; rewrap_done: number }>(sql`select * from app.device_enroll_progress(${enr})`)).rows[0]!,
  );
const missing = (user: string, enr: string) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ data_key_id: string; tenant_id: string }>(sql`select * from app.device_enroll_missing(${enr}, null, 100)`)).rows,
  );
const wrap = (dek: string, device: string, c = planner) =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                   values (${dek}, ${device}, ${P256}, '\\x01'::bytea, '\\x01'::bytea)`));
/** PA 이름의 새 DEK(현재 active 기기 DA1·DA2에만 래핑 — 재래핑 중인 pending 기기는 커밋 검사 대상이 아니다) */
const newDek = (devices: string[] = [DA1, DA2]) =>
  inTenant(t.db, planner, async (tx) => {
    const id = crypto.randomUUID();
    await tx.execute(sql`insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by)
                         values (${id}, ${TA}, ${PA}, 1, 'planner_device')`);
    for (const d of devices)
      await tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                           values (${id}, ${d}, ${P256}, '\\x01'::bytea, '\\x01'::bytea)`);
    return id;
  });
const status = async (table: string, id: string) => (await q1<{ s: string }>(`select status s from app.${table} where id = $1`, [id])).s;
/** 시험 전용 시간 이동: 트리거를 끈 슈퍼유저 트랜잭션에서 분실 유예 기한만 바꾼다(실제 경로는 트리거가 소급·변경을 막는다). */
const setGrace = (user: string, until: string | null) =>
  t.pg.transaction(async (tx) => {
    await tx.query(`set local session_replication_role = replica`);
    await tx.query(`update app.key_generation set loss_cooldown_until = ${until ?? 'null'} where user_id = $1`, [user]);
  });
/** SQLSTATE에 더해 메시지까지 본다(같은 P0001이라도 다른 검사가 막은 것이면 실패). */
async function rejects(p: Promise<unknown>, code: string, re: RegExp): Promise<void> {
  const e = await p.then(
    () => undefined,
    (x: unknown) => x,
  );
  expect(e, 'expected rejection').toBeDefined();
  const o = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  expect(o.code ?? o.cause?.code).toBe(code);
  expect(`${o.cause?.message ?? ''} ${o.message ?? ''}`).toMatch(re);
}

describe('등록 요청(새 기기)', () => {
  it('pending 기기 + 등록(만료 10분), 코드 해시는 bz_app이 읽을 수 없다', SLOW, async () => {
    const r = await request(PA, pk(11), h32(1));
    expect(await status('device_key', r.device_key_id)).toBe('pending');
    const e = await q1<{ s: string; mins: number; fp: boolean }>(
      `select e.status s, round(extract(epoch from e.expires_at - e.created_at) / 60)::int mins,
              d.public_key_sha256 = sha256(d.public_key) fp
         from app.device_enrollment e join app.device_key d on d.id = e.new_device_key_id where e.id = $1`,
      [r.enrollment_id],
    );
    expect(e).toEqual({ s: 'pending', mins: 10, fp: true });
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select code_hash from app.device_enrollment`)), '42501');
  });

  it('잘못된 공개키·코드 해시, 컨텍스트 없음은 거부', SLOW, async () => {
    await expectPgError(request(PA, new Uint8Array(33).fill(2), h32(1)), 'P0001');
    await expectPgError(request(PA, pk(12), new Uint8Array(6)), 'P0001');
    await expectPgError(
      asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select * from app.device_enroll_request(${pk(13)}::bytea, ${P256}, 'browser', 'x', true, ${h32(1)}::bytea)`)),
      'P0001',
    );
  });

  it('새 요청이 이전 열린 등록을 취소하고 그 pending 기기를 폐기한다(사용자당 열린 등록 1개)', SLOW, async () => {
    const a = await request(PA, pk(14), h32(2));
    const b = await request(PA, pk(15), h32(3));
    expect(await status('device_enrollment', a.enrollment_id)).toBe('cancelled');
    expect(await status('device_key', a.device_key_id)).toBe('revoked');
    expect(await status('device_enrollment', b.enrollment_id)).toBe('pending');
  });

  it('bz_app은 기기 행을 직접 만들거나 바꿀 수 없다(등록·폐기는 함수 전용, 사유 제한 우회 차단)', SLOW, async () => {
    await expectPgError(
      asUser(t.db, PA, (tx) =>
        tx.execute(sql`insert into app.device_key (user_id, generation, public_key, public_key_sha256, platform)
                       values (${PA}, 1, '\\x0a99'::bytea, '\\xa999'::bytea, 'browser')`)),
      '42501',
    );
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`update app.device_key set status = 'revoked', revoked_at = now(), revoke_reason = 'generation_shred' where id = ${DAP}`)),
      '42501',
    );
    const can = await q1<{ i: boolean; u: boolean }>(
      `select has_any_column_privilege('bz_app', 'app.device_key', 'INSERT') i, has_any_column_privilege('bz_app', 'app.device_key', 'UPDATE') u`,
    );
    expect(can).toEqual({ i: false, u: false });
  });

  it('bz_app은 등록 행을 직접 만들거나 바꿀 수 없다(함수 전용)', SLOW, async () => {
    await expectPgError(
      asUser(t.db, PA, (tx) => tx.execute(sql`insert into app.device_enrollment (user_id, new_device_key_id, code_hash, expires_at)
                                               values (${PA}, ${DAP}, ${h32(1)}::bytea, now() + interval '5 minutes')`)),
      '42501',
    );
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`update app.device_enrollment set status = 'done'`)), '42501');
  });
});

describe('코드 대조: 시도 5회·만료 10분·승인 기기', () => {
  it('승인 기기는 본인 active 기기만(pending DAP·남의 기기 DB1 거부)', SLOW, async () => {
    await request(PA, pk(21), h32(4));
    await expectPgError(verify(PA, DAP, h32(4)), 'P0001');
    await expectPgError(verify(PA, DB1, h32(4)), 'P0001');
  });

  it('5회 틀리면 locked(종착) — 남은 횟수 4→0, 이후 맞는 코드도 통하지 않고 pending 기기는 폐기', SLOW, async () => {
    const r = await request(PA, pk(22), h32(5));
    const left: number[] = [];
    for (let i = 0; i < 5; i++) {
      const v = await verify(PA, DA1, h32(99));
      expect(v.ok).toBe(false);
      left.push(v.remaining_attempts);
    }
    expect(left).toEqual([4, 3, 2, 1, 0]);
    expect(await status('device_enrollment', r.enrollment_id)).toBe('locked');
    expect(await status('device_key', r.device_key_id)).toBe('revoked');
    const again = await verify(PA, DA1, h32(5));
    expect({ ok: again.ok, status: again.status }).toEqual({ ok: false, status: 'none' });
  });

  it('10분이 지난 등록은 expired로 남고 통과하지 않는다', SLOW, async () => {
    const dev = crypto.randomUUID();
    const enr = crypto.randomUUID();
    const key = pk(23);
    await t.pg.query(
      `insert into app.device_key (id, user_id, generation, public_key, public_key_sha256, platform) values ($1, $2, 1, $3, sha256($3), 'browser')`,
      [dev, PA, key],
    );
    await t.pg.query(
      `insert into app.device_enrollment (id, user_id, new_device_key_id, code_hash, created_at, expires_at)
       values ($1, $2, $3, $4, now() - interval '11 minutes', now() - interval '1 minute')`,
      [enr, PA, dev, h32(6)],
    );
    const v = await verify(PA, DA1, h32(6));
    expect({ ok: v.ok, status: v.status }).toEqual({ ok: false, status: 'expired' });
    expect(await status('device_enrollment', enr)).toBe('expired');
    expect(await status('device_key', dev)).toBe('revoked');
  });

  it('만료는 10분을 넘게 잡을 수 없다(CHECK)', SLOW, async () => {
    await expect(
      t.pg.query(
        `insert into app.device_enrollment (user_id, new_device_key_id, code_hash, expires_at) values ($1, $2, $3, now() + interval '11 minutes')`,
        [PA, DAP, h32(7)],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('코드 대조 후 10분이 지나면 지문 확인을 받지 않는다(다시 요청)', SLOW, async () => {
    const key = pk(24);
    const r = await request(PA, key, h32(12));
    expect((await verify(PA, DA1, h32(12))).ok).toBe(true);
    await t.pg.query(`update app.device_enrollment set code_verified_at = now() - interval '11 minutes' where id = $1`, [r.enrollment_id]);
    await rejects(confirm(PA, r.enrollment_id, DA1, await sha256(key)), 'P0001', /older than 10 minutes/);
    expect(await status('device_enrollment', r.enrollment_id)).toBe('code_verified');
  });
});

describe('승인 → 지문 대조 → 재래핑 → 활성화(원자성)', () => {
  let enr: string;
  let dev: string;
  let fp: Uint8Array;
  let k2: string;

  it('코드가 맞으면 새 기기 지문을 돌려준다. 지문 대조 전에는 새 기기로 래핑할 수 없다', SLOW, async () => {
    const key = pk(31);
    fp = await sha256(key);
    ({ enrollment_id: enr, device_key_id: dev } = await request(PA, key, h32(8)));
    const v = await verify(PA, DA1, h32(8));
    expect(v.ok).toBe(true);
    expect(v.new_device_key_id).toBe(dev);
    expect(Buffer.from(v.public_key_sha256!).equals(Buffer.from(fp))).toBe(true);
    await rejects(wrap(KA, dev), 'P0001', /wrap target/);
  });

  it('지문 불일치·승인 기기 아닌 기기의 확인은 거부, 맞으면 rewrapping', SLOW, async () => {
    await rejects(confirm(PA, enr, DA1, h32(0)), 'P0001', /fingerprint mismatch/);
    await expectPgError(confirm(PA, enr, DA2, fp), 'P0001');
    await expectPgError(confirm(OB, enr, DB1, fp), 'P0001'); // 남의 등록
    const c = await confirm(PA, enr, DA1, fp);
    expect(c.rewrap_total).toBeGreaterThanOrEqual(1);
    expect(await status('device_enrollment', enr)).toBe('rewrapping');
  });

  it('재래핑 자리는 소유자만 채운다: 배정 assistant의 선점(쓰레기 래핑본) 거부, 소유자는 통과', SLOW, async () => {
    const k = await newDek(); // 재래핑 중 생긴 DEK(KA는 다음 테스트의 '누락'으로 남겨 둔다)
    await rejects(wrap(k, dev, ctx(TA, SA, 'assistant')), 'P0001', /wrap target/);
    await wrap(k, dev);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [k, dev])).n).toBe(1);
  });

  it('래핑 누락이 있으면 활성화 거부 → 재래핑 후 재개 중 새 DEK가 생기면 그 1건 때문에 다시 거부', SLOW, async () => {
    await rejects(activate(PA, enr), 'P0001', /not rewrapped/);
    for (const m of await missing(PA, enr)) {
      expect(m.tenant_id).toBe(TA);
      await wrap(m.data_key_id, dev);
    }
    expect(await missing(PA, enr)).toEqual([]);
    k2 = await newDek(); // 재래핑 중 다른 기기가 만든 DEK(새 기기 래핑본 없음)
    const p = await progress(PA, enr);
    expect(p.rewrap_total - p.rewrap_done).toBe(1);
    expect((await missing(PA, enr)).map((m) => m.data_key_id)).toEqual([k2]);
    await rejects(activate(PA, enr), 'P0001', /1 data key\(s\) not rewrapped/);
    expect(await status('device_key', dev)).toBe('pending');
  });

  it('누락 0이면 active, 승인 기기 기록, 등록 done(진행 total = done)', SLOW, async () => {
    await wrap(k2, dev);
    expect(await activate(PA, enr)).toBe(dev);
    const d = await q1<{ status: string; by: string; at: boolean }>(
      `select status, approved_by_device_id::text by, approved_at is not null at from app.device_key where id = $1`,
      [dev],
    );
    expect(d).toEqual({ status: 'active', by: DA1, at: true });
    const e = await q1<{ status: string; t: number; d: number }>(
      `select status, rewrap_total t, rewrap_done d from app.device_enrollment where id = $1`,
      [enr],
    );
    expect(e.status).toBe('done');
    expect(e.t).toBe(e.d);
    // 이제 새 DEK는 새 기기까지 래핑해야 커밋된다
    await rejects(newDek([DA1, DA2]), 'P0001', /not wrapped for 1 active device/);
    await newDek([DA1, DA2, dev]);
  });

  it('남의 등록은 진행·누락·활성화 모두 거부, 남의 등록 행은 보이지 않는다', SLOW, async () => {
    await expectPgError(progress(OB, enr), 'P0001');
    await expectPgError(missing(OB, enr), 'P0001');
    await expectPgError(activate(OB, enr), 'P0001');
    const seen = await asUser(t.db, OB, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int n from app.device_enrollment`)).rows[0]!.n);
    expect(seen).toBe(0);
    const mine = await asUser(t.db, PA, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int n from app.device_enrollment`)).rows[0]!.n);
    expect(mine).toBeGreaterThan(0);
  });
});

describe('활성 기기 상한 3대', () => {
  it('PA는 active 3대(DA1·DA2·새 기기) → 새 등록 요청 거부', SLOW, async () => {
    expect((await q1<{ n: number }>(`select count(*)::int n from app.device_key where user_id = $1 and status = 'active'`, [PA])).n).toBe(3);
    await rejects(request(PA, pk(41), h32(9)), 'P0001', /device limit/);
  });

  it('4번째 active는 트리거가 거부(INSERT·UPDATE 모두, 슈퍼유저 경로 포함)', SLOW, async () => {
    await expect(
      t.pg.query(
        `insert into app.device_key (user_id, generation, public_key, public_key_sha256, platform, status, approved_at)
         values ($1, 1, '\\x0a42', '\\xa42a', 'browser', 'active', now())`,
        [PA],
      ),
    ).rejects.toMatchObject({ code: 'P0001', message: expect.stringMatching(/device limit/) });
    await expect(t.pg.query(`update app.device_key set status = 'active', approved_at = now() where id = $1`, [DAP])).rejects.toMatchObject({
      code: 'P0001',
      message: expect.stringMatching(/device limit/),
    });
  });
});

describe('기기 폐기 = 래핑본 삭제 + 세션 폐기', () => {
  it('device_revoke: 그 기기 래핑본·연결 세션이 사라지고 다른 기기 것은 남는다', SLOW, async () => {
    const sid = (
      await q1<{ id: string }>(`insert into app.auth_session (user_id, device_key_id, expires_at) values ($1, $2, now() + interval '1 day') returning id`, [PA, DA2])
    ).id;
    const other = (
      await q1<{ id: string }>(`insert into app.auth_session (user_id, device_key_id, expires_at) values ($1, $2, now() + interval '1 day') returning id`, [PA, DA1])
    ).id;
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_revoke(${DA2}, 'lost')`));
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key_wrap where device_key_id = $1`, [DA2])).n).toBe(0);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key_wrap where device_key_id = $1`, [DA1])).n).toBeGreaterThan(0);
    const s = await t.pg.query<{ id: string; r: string | null }>(`select id::text, revoke_reason r from app.auth_session where id in ($1, $2)`, [sid, other]);
    expect(Object.fromEntries(s.rows.map((x) => [x.id, x.r]))).toEqual({ [sid]: 'device_revoked', [other]: null });
  });

  it('남의 기기·잘못된 사유·이미 폐기된 기기는 거부', SLOW, async () => {
    await expectPgError(asUser(t.db, OB, (tx) => tx.execute(sql`select app.device_revoke(${DA1}, 'lost')`)), 'P0001');
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_revoke(${DA1}, 'generation_shred')`)), 'P0001');
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_revoke(${DA2}, 'lost')`)), 'P0001');
  });

  it('승인 기기를 폐기하면 그 기기가 진행하던 등록은 취소되고 새 기기·부분 래핑본도 정리된다', SLOW, async () => {
    const key = pk(51);
    const r = await request(PA, key, h32(10));
    await verify(PA, DA1, h32(10));
    await confirm(PA, r.enrollment_id, DA1, await sha256(key));
    await wrap(KA, r.device_key_id);
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_revoke(${DA1}, 'user_revoked')`));
    expect(await status('device_enrollment', r.enrollment_id)).toBe('cancelled');
    expect(await status('device_key', r.device_key_id)).toBe('revoked');
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key_wrap where device_key_id = $1`, [r.device_key_id])).n).toBe(0);
  });
});

describe('분실 선언: 메일 링크 + 24시간 유예 + 취소 (OB)', () => {
  const noCtx = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole(t.db, 'bz_app', fn);
  const declare = (tok: Uint8Array, cancelTok: Uint8Array) =>
    noCtx(async (tx) =>
      (await tx.execute<{ user_id: string; hours: number }>(
        sql`select user_id::text, round(extract(epoch from cooldown_until - now()) / 3600)::int hours
              from app.key_loss_declare(${tok}::bytea, ${cancelTok}::bytea)`,
      )).rows[0]!,
    );
  /** OB 고객 CB1의 민감 필드를 기존 DEK KB로 다시 쓴다(값만 다른 봉투) */
  const writeNote = () => {
    const blob = encBlob(KB);
    blob[blob.length - 1] = 7;
    return inTenant(t.db, ctx(TB, OB, 'owner'), (tx) => tx.execute(sql`update app.customer set medical_note_enc = ${blob}::bytea where id = ${CB1}`));
  };
  const gen = async () =>
    q1<{ status: string; declared: boolean; until: boolean }>(
      `select status, loss_declared_at is not null declared, loss_cooldown_until is not null until from app.key_generation where user_id = $1`,
      [OB],
    );

  it('bz_app은 세대 상태를 직접 바꿀 수 없다(함수 전용)', SLOW, async () => {
    await expectPgError(asUser(t.db, OB, (tx) => tx.execute(sql`update app.key_generation set status = 'loss_pending'`)), '42501');
    const can = await q1<{ c: boolean }>(`select has_any_column_privilege('bz_app', 'app.key_generation', 'UPDATE') c`);
    expect(can.c).toBe(false);
  });

  it('요청 → 메일 링크로 선언 → loss_pending(유예 24시간). 링크는 1회용, 사용자 컨텍스트에서는 선언 불가', SLOW, async () => {
    const enr = await request(OB, pk(60), h32(13)); // 선언 전부터 진행 중이던 등록
    await asUser(t.db, OB, (tx) => tx.execute(sql`select app.key_loss_request(${h32(0x61)}::bytea)`));
    await expectPgError(asUser(t.db, OB, (tx) => tx.execute(sql`select * from app.key_loss_declare(${h32(0x61)}::bytea, ${h32(0x62)}::bytea)`)), 'P0001');
    await expectPgError(declare(h32(0x70), h32(0x62)), 'P0001'); // 모르는 토큰
    expect(await declare(h32(0x61), h32(0x62))).toEqual({ user_id: OB, hours: 24 });
    expect(await gen()).toEqual({ status: 'loss_pending', declared: true, until: true });
    await expectPgError(declare(h32(0x61), h32(0x63)), 'P0001'); // 재사용
    // 선언하면 진행 중이던 등록은 취소되고 그 pending 기기는 폐기된다
    expect(await status('device_enrollment', enr.enrollment_id)).toBe('cancelled');
    expect(await status('device_key', enr.device_key_id)).toBe('revoked');
  });

  it('유예 중: 새 DEK 거부, 기존 DEK로 민감 필드 쓰기 거부, 서명 링크 발급 거부, 기기 등록 거부, 유예 단축·shredding 거부', SLOW, async () => {
    await rejects(writeNote(), 'P0001', /under loss declaration/);
    await rejects(
      inTenant(t.db, ctx(TB, OB, 'owner'), (tx) =>
        tx.execute(sql`insert into app.data_key (tenant_id, owner_user_id, generation, created_by) values (${TB}, ${OB}, 1, 'planner_device')`)),
      'P0001',
      /not the owner's active generation/,
    );
    await t.pg.query(`update app.signature_request set status = 'revoked' where claim_id = $1 and status in ('pending','opened')`, [CLB]);
    const issue = () =>
      inTenant(t.db, ctx(TB, OB, 'owner'), (tx) =>
        tx.execute(sql`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by)
                       values (${TB}, ${CLB}, ${h32(0x71)}::bytea, '{insured}', now() + interval '72 hours', ${OB})`));
    await rejects(issue(), 'P0001', /under loss declaration/);
    await rejects(request(OB, pk(61), h32(11)), 'P0001', /no active key generation/);
    await expect(t.pg.query(`update app.key_generation set loss_cooldown_until = now() where user_id = $1`, [OB])).rejects.toMatchObject({ code: 'P0001', message: expect.stringMatching(/cannot be changed/) });
    await expect(t.pg.query(`update app.key_generation set status = 'shredding' where user_id = $1`, [OB])).rejects.toMatchObject({
      code: 'P0001',
      message: expect.stringMatching(/grace period is not over/),
    });
  });

  it('메일 취소 링크로 취소 → active, 이후 민감 쓰기·서명 링크 발급 가능', SLOW, async () => {
    await expectPgError(noCtx((tx) => tx.execute(sql`select app.key_loss_cancel_by_token(${h32(0x61)}::bytea)`)), 'P0001'); // 선언 토큰으로는 취소 불가
    const u = await noCtx(async (tx) => (await tx.execute<{ u: string }>(sql`select app.key_loss_cancel_by_token(${h32(0x62)}::bytea)::text u`)).rows[0]!.u);
    expect(u).toBe(OB);
    expect(await gen()).toEqual({ status: 'active', declared: false, until: false });
    await writeNote(); // 취소 뒤에는 민감 쓰기 가능
    await inTenant(t.db, ctx(TB, OB, 'owner'), (tx) =>
      tx.execute(sql`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by)
                     values (${TB}, ${CLB}, ${h32(0x72)}::bytea, '{insured}', now() + interval '72 hours', ${OB})`));
    await expectPgError(noCtx((tx) => tx.execute(sql`select app.key_loss_cancel_by_token(${h32(0x62)}::bytea)`)), 'P0001'); // 1회용
  });

  it('서명 링크 발급은 소유자 세대 행을 잠근다(동시 분실 선언과 직렬화): 발급 트랜잭션이 세대 행 xmax의 잠금 보유자', SLOW, async () => {
    await t.pg.query(`update app.signature_request set status = 'revoked' where claim_id = $1 and status in ('pending','opened')`, [CLB]);
    const lockedByMe = async (tx: Parameters<Parameters<typeof inTenant>[2]>[0]) =>
      (await tx.execute<{ l: boolean }>(sql`select xmax = pg_current_xact_id()::xid l from app.key_generation where user_id = ${OB}`)).rows[0]!.l;
    const seen = await inTenant(t.db, ctx(TB, OB, 'owner'), async (tx) => {
      const before = await lockedByMe(tx);
      await tx.execute(sql`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by)
                           values (${TB}, ${CLB}, ${h32(0x73)}::bytea, '{insured}', now() + interval '72 hours', ${OB})`);
      return { before, after: await lockedByMe(tx) };
    });
    expect(seen).toEqual({ before: false, after: true });
    await t.pg.query(`update app.signature_request set status = 'revoked' where claim_id = $1 and status in ('pending','opened')`, [CLB]);
  });

  it('남은 기기에서 본인 취소, 취소할 선언이 없으면 거부', SLOW, async () => {
    await asUser(t.db, OB, (tx) => tx.execute(sql`select app.key_loss_request(${h32(0x64)}::bytea)`));
    await declare(h32(0x64), h32(0x65));
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select app.key_loss_cancel()`)), 'P0001'); // PA는 선언 없음
    await asUser(t.db, OB, (tx) => tx.execute(sql`select app.key_loss_cancel()`));
    expect((await gen()).status).toBe('active');
    await expectPgError(noCtx((tx) => tx.execute(sql`select app.key_loss_cancel_by_token(${h32(0x65)}::bytea)`)), 'P0001'); // 취소로 링크 무효
  });

  it('유예가 끝난 세대만 shredding으로 갈 수 있다: 24시간 미만·소급 선언 거부, 기한 없음(NULL)도 거부', SLOW, async () => {
    const enter = (declared: string, until: string) =>
      t.pg.query(`update app.key_generation set status = 'loss_pending', loss_declared_at = ${declared}, loss_cooldown_until = ${until} where user_id = $1`, [OB]);
    const shred = () => t.pg.query(`update app.key_generation set status = 'shredding' where user_id = $1`, [OB]);
    await expect(enter('now()', "now() + interval '1 hour'")).rejects.toMatchObject({ code: 'P0001', message: expect.stringMatching(/24 hour grace/) });
    await expect(enter("now() - interval '25 hours'", "now() - interval '1 hour'")).rejects.toMatchObject({
      code: 'P0001',
      message: expect.stringMatching(/24 hour grace/),
    }); // 소급 선언
    await enter('now()', "now() + interval '24 hours'");
    await setGrace(OB, null); // 0017 이전 모양의 행(기한 없음)
    await expect(shred()).rejects.toMatchObject({ code: 'P0001', message: expect.stringMatching(/grace period is not over/) });
    await setGrace(OB, "now() - interval '1 second'"); // 유예 경과
    await shred();
  });
});

describe('재입력 표시(sensitive_reentry) RLS', () => {
  const read = (c: ReturnType<typeof ctx>) =>
    inTenant(t.db, c, async (tx) => (await tx.execute<{ o: string }>(sql`select owner_user_id::text o from app.sensitive_reentry`)).rows.map((r) => r.o));

  it('같은 테넌트 담당자·owner·admin·배정 assistant만 보이고 다른 테넌트 행은 0', SLOW, async () => {
    expect(await read(planner)).toEqual([PA]);
    expect(await read(ctx(TA, OA, 'owner'))).toEqual([PA]);
    expect(await read(ctx(TA, AA, 'admin'))).toEqual([PA]);
    expect(await read(ctx(TA, SA, 'assistant'))).toEqual([PA]);
    expect(await read(ctx(TB, OB, 'owner'))).toEqual([OB]);
  });

  it('해결 표시는 담당자 쓰기 범위만, 해결된 행 재수정(되돌리기 포함) 불가, bz_app은 새 표시를 만들 수 없다', SLOW, async () => {
    const resolve = (c: ReturnType<typeof ctx>) =>
      inTenant(t.db, c, (tx) => tx.execute(sql`update app.sensitive_reentry set resolved_at = now(), resolved_via = 'planner_input' where resolved_at is null`));
    await resolve(ctx(TA, AA, 'admin')); // admin은 쓰기 범위 밖 → 0행
    expect((await q1<{ n: number }>(`select count(*)::int n from app.sensitive_reentry where tenant_id = $1 and resolved_at is null`, [TA])).n).toBe(1);
    await resolve(planner);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.sensitive_reentry where tenant_id = $1 and resolved_at is null`, [TA])).n).toBe(0);
    // 해결된 행은 다시 고칠 수 없다(되돌리기·경로 바꾸기 모두 0행)
    await inTenant(t.db, planner, (tx) => tx.execute(sql`update app.sensitive_reentry set resolved_at = null, resolved_via = null`));
    await inTenant(t.db, planner, (tx) => tx.execute(sql`update app.sensitive_reentry set resolved_via = 'customer_link'`));
    const after = await t.pg.query<{ v: string | null }>(`select resolved_via v from app.sensitive_reentry where tenant_id = $1`, [TA]);
    expect(after.rows.map((r) => r.v)).toEqual(['planner_input']);
    await expectPgError(
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
                       values (${TA}, ${PA}, 'customer', gen_random_uuid(), 'x', ${KA}, 1)`)),
      '42501',
    );
  });

  it('열린 표시는 (대상, 필드)당 1개, 해결 뒤에는 같은 필드를 다시 표시할 수 있다', SLOW, async () => {
    // 세대는 active 그대로(0018 N3 검사는 아래 별도 테스트) — 유일 인덱스만 보도록 트리거를 끄고 넣는다(인덱스는 그대로 걸린다)
    const ins = () =>
      t.pg.transaction(async (tx) => {
        await tx.query(`set local session_replication_role = replica`);
        await tx.query(
          `insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
           select tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation from app.sensitive_reentry where tenant_id = $1 limit 1`,
          [TA],
        );
      });
    await ins(); // 기존 행은 해결됨 → 새 열린 표시 허용
    await expect(ins()).rejects.toMatchObject({ code: '23505' });
  });

  it('표시는 잃은 DEK의 테넌트·소유자·세대와 맞고 그 세대가 파기 중이어야 한다(0018 N3), bz_jobs 직접 INSERT는 회수', SLOW, async () => {
    // 0018부터 생성 경로는 app.key_shred_batch(DEFINER)뿐이다. 트리거 자체는 슈퍼유저 INSERT에도 걸린다
    const ins = (owner: string, dek: string) =>
      `insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
       values ('${TA}', '${owner}', 'customer', gen_random_uuid(), 'rrn_enc', '${dek}', 1)`;
    await rejects(t.pg.query(ins(OB, KB)), 'P0001', /does not match/); // TA 행이 TB의 DEK·OB를 가리킴
    await rejects(t.pg.query(ins(PA, KB)), 'P0001', /does not match/);
    await rejects(t.pg.query(ins(PA, KA)), 'P0001', /not being shredded/); // 맞지만 PA 세대는 active
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql.raw(ins(PA, KA))), 'bz_jobs'),
      '42501',
    );
  });
});
