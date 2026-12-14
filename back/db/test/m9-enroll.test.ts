import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, ctx, DA1, DA2, DAP, DB1, inTenant, KA, OB, P256, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { SEED_M5 } from './fixtures-m5';
import { SEED_M9 } from './fixtures-m9';

// 0017: 기기 등록·승인(코드·지문·재래핑·활성화 원자성)·상한 3대·폐기 정리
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

describe('0029 제거 1차(SE-00): 폐지 객체 없음', () => {
  // 분실 선언(key_loss_token·key_loss_*)은 0076이 서버 측 암호화에 맞춰 다시 만들었다(m10-0076.test.ts)
  it('옛 파기·재입력 표시·건너뛰기·증인 객체와 internal_key_shred* 정책이 없고, 남는 기기 함수는 표식을 참조하지 않는다', SLOW, async () => {
    const gone = await t.pg.query<{ n: string }>(
      `select relname n from pg_class where relnamespace = 'app'::regnamespace and relname in ('sensitive_reentry','data_key_unrecoverable')
       union all select proname from pg_proc where pronamespace = 'app'::regnamespace
         and (proname like 'key_shred_%' or proname in ('sensitive_reentry_check','file_slot_live','dek_unrecoverable',
              'device_enroll_skip_unrecoverable','device_enroll_report_unopenable','device_enroll_witness_items','device_enroll_witness_rewrap'))
       union all select policyname from pg_policies where policyname like 'internal_key_shred%'
       union all select indexname from pg_indexes where indexname = 'file_unpurged_dek'`,
    );
    expect(gone.rows).toEqual([]);
    const refs = await t.pg.query<{ n: string }>(
      `select proname n from pg_proc where pronamespace = 'app'::regnamespace and proname like 'device_enroll_%' and prosrc like '%data_key_unrecoverable%'`,
    );
    expect(refs.rows).toEqual([]);
  });
});

describe('key_generation 직접 변경 금지', () => {
  it('bz_app은 세대 상태를 직접 바꿀 수 없다(0017 REVOKE)', SLOW, async () => {
    await expectPgError(
      asUser(t.db, OB, (tx) => tx.execute(sql`update app.key_generation set status = 'loss_pending' where user_id = ${OB}`)),
      '42501',
    );
  });
});
