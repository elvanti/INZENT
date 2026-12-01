import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deviceKey } from './support/schema/app';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, asUser, ctx, DA1, DA2, DAP, DB1, inTenant, KA, OA, OB, P256, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';

const golden = JSON.parse(
  readFileSync(new URL('../../../packages/crypto-core/test/vectors/golden-envelope-v1.json', import.meta.url), 'utf8'),
) as { envelope: string; dataKeyId: string };

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});
const planner = ctx(TA, PA, 'planner');
const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));

/** PA(테넌트 A) 이름으로 DEK 1개 + 주어진 기기 래핑본을 한 트랜잭션에 제출. */
const submitDek = (wraps: { device: string; alg?: string }[], opts: { generation?: number; c?: typeof planner } = {}) =>
  inTenant(t.db, opts.c ?? planner, async (tx) => {
    const id = crypto.randomUUID();
    await tx.execute(sql`insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by)
                         values (${id}, ${TA}, ${PA}, ${opts.generation ?? 1}, 'planner_device')`);
    for (const w of wraps)
      await tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                           values (${id}, ${w.device}, ${w.alg ?? P256}, '\\x01'::bytea, '\\x01'::bytea)`);
    return id;
  });

describe('enc_dek_id', () => {
  it('crypto-core 골든 벡터의 봉투에서 dataKeyId를 읽는다', SLOW, async () => {
    const r = await t.pg.query<{ id: string }>(`select app.enc_dek_id($1::bytea::app.enc_blob)::text id`, [hex(golden.envelope)]);
    expect(r.rows[0]!.id).toBe(golden.dataKeyId);
  });
});

describe('DEK 래핑 규칙', () => {
  it('현재 세대 active 기기 전부(DA1·DA2)에 래핑하면 커밋된다(pending DAP는 제외)', SLOW, async () => {
    const id = await submitDek([{ device: DA1 }, { device: DA2 }]);
    const n = await t.pg.query<{ n: number }>(`select count(*)::int n from app.data_key_wrap where data_key_id = $1`, [id]);
    expect(n.rows[0]!.n).toBe(2);
  });

  it('active 기기 하나라도 빠지면 커밋 시 거부', SLOW, async () => {
    await expectPgError(submitDek([{ device: DA1 }]), 'P0001');
  });

  // active 기기 전부(DA1·DA2)를 덮은 위에 잘못된 대상을 더한다 → 커밋 검사가 아니라 대상 검사가 막는지 본다
  it.each([
    ['다른 사용자 기기', DB1],
    ['pending 기기', DAP],
  ])('%s로 래핑 → 거부', SLOW, async (_n, device) => {
    await expectPgError(submitDek([{ device: DA1 }, { device: DA2 }, { device }]), 'P0001');
  });

  it('alg 불일치 래핑 → 거부(나머지 기기는 모두 덮음)', SLOW, async () => {
    await expectPgError(submitDek([{ device: DA1 }, { device: DA2, alg: 'hpke-x25519-sha256-aes256gcm' }]), 'P0001');
  });

  it('DEK 세대가 소유자 현재 세대가 아니면 거부', SLOW, async () => {
    await expectPgError(submitDek([{ device: DA1 }, { device: DA2 }], { generation: 2 }), 'P0001');
  });

  it('배정된 assistant는 planner 소유 DEK를 만들 수 있고, admin은 남의 DEK를 못 만든다', SLOW, async () => {
    await submitDek([{ device: DA1 }, { device: DA2 }], { c: ctx(TA, SA, 'assistant') });
    await expectPgError(submitDek([{ device: DA1 }, { device: DA2 }], { c: ctx(TA, AA, 'admin') }), '42501');
  });

  it('alg: 허용값 밖은 거부되고, device_key·data_key_wrap 둘 다 NOT NULL + 허용값 CHECK가 있다', SLOW, async () => {
    await expectPgError(submitDek([{ device: DA1 }, { device: DA2, alg: 'rsa' }]), 'P0001'); // 트리거가 CHECK보다 먼저 막음
    const r = await t.pg.query<{ t: string; nn: boolean; chk: boolean }>(
      `select c.relname t, a.attnotnull nn,
              exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'c'
                      and pg_get_constraintdef(k.oid) like '%hpke-p256-sha256-aes256gcm%') chk
         from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'alg'
        where c.relnamespace = 'app'::regnamespace and c.relname in ('device_key','data_key_wrap') order by 1`,
    );
    expect(r.rows).toEqual([
      { t: 'data_key_wrap', nn: true, chk: true },
      { t: 'device_key', nn: true, chk: true },
    ]);
  });
});

describe('기기', () => {
  it('device_key: alg 허용값·active엔 approved_at 필수', SLOW, async () => {
    const ins = (alg: string, status: string, approved: boolean) =>
      t.pg.query(
        `insert into app.device_key (user_id, generation, alg, public_key, public_key_sha256, platform, status, approved_at)
         values ($1, 1, $2, '\\x00'::bytea, gen_random_bytes(32), 'browser', $3, ${approved ? 'now()' : 'null'})`,
        [PA, alg, status],
      );
    await expect(ins('ecdh-p521', 'pending', false)).rejects.toMatchObject({ code: '23514' });
    await expect(ins(P256, 'active', false)).rejects.toMatchObject({ code: '23514' });
  });

  it('본인 기기만 보인다(Drizzle, 비밀 아닌 열)', SLOW, async () => {
    const mine = await asUser(t.db, PA, (tx) => tx.select({ id: deviceKey.id }).from(deviceKey));
    expect(mine.map((d) => d.id).sort()).toEqual([DA1, DA2, DAP].sort());
    expect(await asUser(t.db, OB, async (tx) => (await tx.select().from(deviceKey)).map((d) => d.id))).toEqual([DB1]);
  });

  it('auth_session.device_key_id는 실제 기기를 가리켜야 한다', SLOW, async () => {
    await expect(
      t.pg.query(`update app.auth_session set device_key_id = gen_random_uuid() where user_id = $1`, [PA]),
    ).rejects.toMatchObject({ code: '23503' });
  });
});

describe('래핑본 열람(bz_crypto) — 요청 기기 것만', () => {
  const crypto_ = (userId: string, deviceId: string) =>
    inTenant(t.db, { ...ctx(TA, userId, 'planner'), deviceId }, async (tx) =>
      (await tx.execute<{ d: string }>(sql`select device_key_id::text d from app.data_key_wrap where data_key_id = ${KA}`)).rows.map((r) => r.d),
    'bz_crypto');

  it('bz_app은 래핑본을 읽을 수 없다', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select wrapped_dek from app.data_key_wrap`)), '42501');
  });

  it('본인 active 기기 DA1 → DA1 래핑본 1개만', SLOW, async () => {
    expect(await crypto_(PA, DA1)).toEqual([DA1]);
  });

  it('남의 사용자 이름으로 DA1을 대면 0개', SLOW, async () => {
    expect(await crypto_(OB, DA1)).toEqual([]);
  });
});

describe('기기 폐기 = 그 기기 래핑본만 삭제(crypto-shred)', () => {
  it('DA2 폐기 → DA2 래핑본 삭제, DA1 래핑본·DEK 유지, 이후 새 DEK는 DA1만으로 충분', SLOW, async () => {
    // 0017부터 기기 폐기는 함수 전용(bz_app 직접 UPDATE 회수) — 같은 폐기를 device_revoke로 한다
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_revoke(${DA2}, 'lost')`));
    const r = await t.pg.query<{ d: string }>(`select device_key_id::text d from app.data_key_wrap where data_key_id = $1`, [KA]);
    expect(r.rows.map((x) => x.d)).toEqual([DA1]);
    const k = await t.pg.query<{ status: string }>(`select status from app.data_key where id = $1`, [KA]);
    expect(k.rows[0]!.status).toBe('active');
    await submitDek([{ device: DA1 }]);
  });
});

describe('key_generation 전이 표', () => {
  // 0017: loss_pending 진입은 지금 시각의 선언 + 24시간 유예가 필요하고(소급 금지) shredding은 유예가 끝난 뒤에만.
  // 유예 경과는 시험 전용 시간 이동(트리거를 끈 슈퍼유저 트랜잭션에서 기한만 과거로)으로 흉내 낸다.
  const set = async (status: string) => {
    if (status !== 'loss_pending') return t.pg.query(`update app.key_generation set status = $1 where user_id = $2`, [status, OB]);
    await t.pg.query(
      `update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours'
        where user_id = $1`,
      [OB],
    );
    return t.pg.transaction(async (tx) => {
      await tx.query(`set local session_replication_role = replica`);
      await tx.query(`update app.key_generation set loss_cooldown_until = now() - interval '1 second' where user_id = $1`, [OB]);
    });
  };

  it('허용: active→loss_pending→active(취소)→loss_pending→shredding→shredded', SLOW, async () => {
    for (const s of ['loss_pending', 'active', 'loss_pending', 'shredding', 'shredded']) await set(s);
  });

  it.each([['active'], ['loss_pending'], ['shredding']])('거부: shredded → %s', SLOW, async (s) => {
    await expect(set(s)).rejects.toMatchObject({ code: 'P0001' });
  });

  it('거부: 건너뛰기(active→shredded), 세대 번호 변경', SLOW, async () => {
    await expect(t.pg.query(`update app.key_generation set status = 'shredded' where user_id = $1`, [PA])).rejects.toMatchObject({ code: 'P0001' });
    await expect(t.pg.query(`update app.key_generation set generation = 9 where user_id = $1`, [PA])).rejects.toMatchObject({ code: 'P0001' });
  });
});

describe('공개키 목록 recipient_keys', () => {
  it('같은 테넌트 구성원은 소유자 현재 세대 active 기기 공개키를 받는다', SLOW, async () => {
    const r = await inTenant(t.db, ctx(TA, SA, 'assistant'), (tx) =>
      tx.execute<{ id: string; alg: string }>(sql`select id::text, alg from app.recipient_keys(${PA}) order by id`),
    );
    expect(r.rows.map((x) => x.id)).toEqual([DA1]);  // DA2는 위에서 폐기됨, DAP는 pending
    expect(r.rows[0]!.alg).toBe(P256);
  });

  it('다른 테넌트 사용자는 거부', SLOW, async () => {
    await expectPgError(inTenant(t.db, ctx(TB, OB, 'owner'), (tx) => tx.execute(sql`select * from app.recipient_keys(${PA})`)), 'P0001');
  });
});

describe('refresh_token', () => {
  it('bz_app 접근 불가(DEFINER 함수 전용), 세션당 살아 있는 토큰 1개', SLOW, async () => {
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select id from app.refresh_token`)), '42501');
    const s = (await t.pg.query<{ id: string }>(`select id from app.auth_session where user_id = $1 limit 1`, [OB])).rows[0]!.id;
    await t.pg.query(`insert into app.refresh_token (session_id, token_hash, expires_at) values ($1, '\\x01', now() + interval '14 days')`, [s]);
    await expect(
      t.pg.query(`insert into app.refresh_token (session_id, token_hash, expires_at) values ($1, '\\x02', now() + interval '14 days')`, [s]),
    ).rejects.toMatchObject({ code: '23505' });
  });
});

void TB;

describe('래핑본 제출 주체 — DEK 소유자 본인 또는 배정 assistant만', () => {
  const DA3 = '00000000-0000-4000-8000-0000000000e5';
  const wrapKA = (c: ReturnType<typeof ctx>) =>
    inTenant(t.db, c, (tx) =>
      tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                     values (${KA}, ${DA3}, ${P256}, '\\x09'::bytea, '\\x09'::bytea)`));

  beforeAll(async () => {
    // PA의 새 active 기기 DA3 — 기존 DEK KA의 재래핑 대상(아직 래핑본 없음)
    await t.pg.query(
      `insert into app.device_key (id, user_id, generation, public_key, public_key_sha256, platform, status, approved_at)
       values ($1, $2, 1, '\\x0a05', '\\xa5', 'browser', 'active', now())`,
      [DA3, PA],
    );
  });

  it('같은 테넌트 admin·owner는 남의 DEK 래핑본을 넣을 수 없다(재래핑 자리 선점 차단)', SLOW, async () => {
    await expectPgError(wrapKA(ctx(TA, AA, 'admin')), '42501');
    await expectPgError(wrapKA(ctx(TA, OA, 'owner')), '42501');
  });

  it('소유자 본인은 새 기기로 재래핑할 수 있다', SLOW, async () => {
    await wrapKA(planner);
    const n = await t.pg.query<{ n: number }>(
      `select count(*)::int n from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [KA, DA3]);
    expect(n.rows[0]!.n).toBe(1);
  });
});
