import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, ctx, DA1, DA2, inTenant, KA, OB, P256, PA, SEED_M2, TA } from './fixtures-m2';

// 0026(D053-M3a, D-055 범위 재검토 M1): 증인 기기가 자기가 열 수 있는 DEK를 새 기기 공개키로 재래핑해 낸다(교차 쓰레기 래핑본 교착 해소).
// PA: active DA1(승인 기기)·DA2(증인). KA·K3·K4 = DA1·DA2에 래핑된 DEK. 래핑본 내용은 DB가 검증하지 않는다(브라우저 실키 검증은
// back/api/test/device-enroll-witness-rewrap.test.ts). 여기서는 DB가 강제하는 범위·검사·잠금·감사·누락 계산을 본다.
let t: TestDb;
const K3 = '00000000-0000-4000-8000-000000002603';
const K4 = '00000000-0000-4000-8000-000000002604';
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(`begin;
    insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values
      ('${K3}', '${TA}', '${PA}', 1, 'planner_device'), ('${K4}', '${TA}', '${PA}', 1, 'planner_device');
    insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values
      ('${K3}', '${DA1}', '${P256}', '\\x03', '\\x03'), ('${K3}', '${DA2}', '${P256}', '\\x03', '\\x03'),
      ('${K4}', '${DA1}', '${P256}', '\\x04', '\\x04'), ('${K4}', '${DA2}', '${P256}', '\\x04', '\\x04');
    commit;`);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
const h32 = (b: number) => new Uint8Array(32).fill(b);
const sha256 = async (u: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', u));
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
const q1 = async <T>(s: string, p: unknown[] = []) => (await q<T>(s, p))[0]!;

async function enrollment(key: number, approver: string) {
  const k = pk(key);
  const r = await asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ enrollment_id: string; device_key_id: string }>(
      sql`select * from app.device_enroll_request(${k}::bytea, ${P256}, 'browser', '새 폰', true, ${h32(key)}::bytea)`,
    )).rows[0]!,
  );
  await asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.device_enroll_verify_code(${approver}, ${h32(key)}::bytea)`));
  const fp = await sha256(k);
  await asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.device_enroll_confirm(${r.enrollment_id}, ${approver}, ${fp}::bytea)`));
  return { enr: r.enrollment_id, dev: r.device_key_id, fp };
}
const skip = (enr: string, approver: string, dek: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ outcome: string }>(sql`select * from app.device_enroll_skip_unrecoverable(${enr}, ${approver}, ${dek})`)).rows[0]!.outcome,
  );
const report = (enr: string, device: string, dek: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ ok: boolean }>(sql`select app.device_enroll_report_unopenable(${enr}, ${device}, ${dek}) ok`)).rows[0]!.ok,
  );
const witnessRewrap = (enr: string, witness: string, fp: Uint8Array | null, dek: string, opts: { user?: string; alg?: string } = {}) =>
  asUser(t.db, opts.user ?? PA, async (tx) =>
    (await tx.execute<{ ok: boolean }>(
      sql`select app.device_enroll_witness_rewrap(${enr}, ${witness}, ${fp}::bytea, ${dek}, ${opts.alg ?? P256}, '\\x0a'::bytea, '\\x0b'::bytea) ok`,
    )).rows[0]!.ok,
  );
const items = (device: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ data_key_id: string }>(sql`select * from app.device_enroll_witness_items(${device})`)).rows.map((r) => r.data_key_id),
  );
const missing = (enr: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ data_key_id: string }>(sql`select * from app.device_enroll_missing(${enr}, null, 100)`)).rows.map((r) => r.data_key_id),
  );
const progress = (enr: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ rewrap_total: number; rewrap_done: number }>(sql`select * from app.device_enroll_progress(${enr})`)).rows[0]!,
  );
const activate = (enr: string) =>
  asUser(t.db, PA, async (tx) => (await tx.execute<{ d: string }>(sql`select app.device_enroll_activate(${enr})::text d`)).rows[0]!.d);
const audits = () =>
  q<{ actor_id: string; entity_id: string; tenant_id: string | null; meta: Record<string, unknown> }>(
    `select actor_id::text, entity_id::text, tenant_id::text, meta from audit.audit_log where action = 'device_witness_rewrap' order by id`,
  );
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

describe('0026 witness rewrap', () => {
  let e: { enr: string; dev: string; fp: Uint8Array };

  it('DEFINER 위생·권한: search_path 고정, 소유자 bz_owner, PUBLIC·다른 앱 역할 EXECUTE 없음, 컨텍스트 없는 호출 거부', SLOW, async () => {
    for (const sig of [
      'app.device_enroll_witness_rewrap(uuid, uuid, bytea, uuid, text, bytea, bytea)',
      'app.device_enroll_witness_items(uuid)',
    ]) {
      const fn = await q1<{ definer: boolean; cfg: string[]; owner: string; pub: boolean; app: boolean; cr: boolean; jobs: boolean; op: boolean }>(
        `select p.prosecdef definer, p.proconfig cfg, pg_get_userbyid(p.proowner) owner,
                has_function_privilege('public', p.oid, 'EXECUTE') pub, has_function_privilege('bz_app', p.oid, 'EXECUTE') app,
                has_function_privilege('bz_crypto', p.oid, 'EXECUTE') cr, has_function_privilege('bz_jobs', p.oid, 'EXECUTE') jobs,
                has_function_privilege('bz_operator', p.oid, 'EXECUTE') op
           from pg_proc p where p.oid = '${sig}'::regprocedure`,
      );
      expect(fn).toEqual({ definer: true, cfg: ['search_path=pg_catalog, pg_temp'], owner: 'bz_owner', pub: false, app: true, cr: false, jobs: false, op: false });
    }
    e = await enrollment(71, DA1);
    await expectPgError(
      asRole(t.db, 'bz_app', (tx) =>
        tx.execute(sql`select app.device_enroll_witness_rewrap(${e.enr}, ${DA2}, ${e.fp}::bytea, ${KA}, ${P256}, '\\x0a'::bytea, '\\x0b'::bytea)`)),
      'P0001',
    );
    await expectPgError(
      asUser(t.db, PA, (tx) =>
        tx.execute(sql`select app.device_enroll_witness_rewrap(${e.enr}, ${DA2}, ${e.fp}::bytea, ${KA}, ${P256}, '\\x0a'::bytea, '\\x0b'::bytea)`), 'bz_crypto'),
      '42501',
    );
  });

  it('승인 기기가 이 등록에서 열 수 없다고 알리기 전에는 증인이 낼 수 없다(승인 기기가 옮길 키에 끼어들지 않음)', SLOW, async () => {
    await rejects(witnessRewrap(e.enr, DA2, e.fp, KA), 'P0001', /not reported unopenable by the approver/);
    expect(await skip(e.enr, DA1, KA)).toBe('other_device');
    expect(await skip(e.enr, DA1, K3)).toBe('other_device');
    expect(await skip(e.enr, DA1, K4)).toBe('other_device');
    expect((await items(DA2)).sort()).toEqual([KA, K3, K4].sort());
  });

  it('거부: 증인 자격(승인 기기·새 기기·남의 사용자), 지문 불일치·누락, alg 불일치, 증인 래핑본 없음, 증인 자신의 열 수 없음 알림과 모순, 분실 유예', SLOW, async () => {
    await rejects(witnessRewrap(e.enr, DA1, e.fp, KA), 'P0001', /witness must be another active device/);
    await rejects(witnessRewrap(e.enr, e.dev, e.fp, KA), 'P0001', /witness must be another active device/);
    await rejects(witnessRewrap(e.enr, DA2, e.fp, KA, { user: OB }), 'P0001', /enrollment not found/);
    await rejects(witnessRewrap(e.enr, DA2, h32(9), KA), 'P0001', /fingerprint mismatch/);
    await rejects(witnessRewrap(e.enr, DA2, null, KA), 'P0001', /fingerprint mismatch/);
    await rejects(witnessRewrap(e.enr, DA2, e.fp, KA, { alg: 'hpke-x25519-sha256-aes256gcm' }), 'P0001', /wrap target/);
    // 증인 래핑본 없음: K3의 DA2 래핑본을 지운다(슈퍼유저)
    await t.pg.query(`delete from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [K3, DA2]);
    await rejects(witnessRewrap(e.enr, DA2, e.fp, K3), 'P0001', /witness has no wrap/);
    // 모순: 이 증인이 K4를 열 수 없다고 알렸으면 K4를 재래핑해 낼 수 없다
    expect(await report(e.enr, DA2, K4)).toBe(true);
    await rejects(witnessRewrap(e.enr, DA2, e.fp, K4), 'P0001', /already reported unopenable or skipped/);
    await t.pg.query(`update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours'
                      where user_id = $1 and status = 'active'`, [PA]);
    await rejects(witnessRewrap(e.enr, DA2, e.fp, KA), 'P0001', /key generation is not active/);
    await t.pg.query(`update app.key_generation set status = 'active', loss_declared_at = null, loss_cooldown_until = null where user_id = $1`, [PA]);
    expect(await q(`select 1 from app.data_key_wrap where device_key_id = $1`, [e.dev])).toEqual([]);
    expect(await audits()).toEqual([]);
  });

  it('증인 재래핑 → 새 기기 정상 래핑본(누락·진행이 옮긴 키로 셈), 재시도 멱등, 확인 목록에서 빠짐, 승인 기기 건너뛰기는 already rewrapped → 나머지 건너뛰고 활성화', SLOW, async () => {
    const before = await progress(e.enr);
    expect(await witnessRewrap(e.enr, DA2, e.fp, KA)).toBe(true);
    expect(await q(`select alg, enc, wrapped_dek from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [KA, e.dev])).toHaveLength(1);
    expect(await witnessRewrap(e.enr, DA2, e.fp, KA)).toBe(false); // 바꾸지 않는다
    expect(await items(DA2)).toEqual([]); // K3(래핑본 없음)·K4(알림)·KA(옮김) 모두 빠짐
    expect(await missing(e.enr)).not.toContain(KA);
    const after = await progress(e.enr);
    expect(after.rewrap_done).toBe(before.rewrap_done + 1);
    await rejects(skip(e.enr, DA1, KA), 'P0001', /already rewrapped/);
    // K3: 다른 기기 래핑본이 없어 바로 건너뜀, K4: 증인 알림이 있어 건너뜀 → 이후 증인 재래핑 거부(이미 건너뜀)
    expect(await skip(e.enr, DA1, K3)).toBe('skipped');
    expect(await skip(e.enr, DA1, K4)).toBe('skipped');
    await rejects(witnessRewrap(e.enr, DA2, e.fp, K4), 'P0001', /already reported unopenable or skipped/);
    // 나머지(시드의 다른 DEK)는 승인 기기가 정상 경로로 옮긴다
    for (const dek of await missing(e.enr))
      await inTenant(t.db, ctx(TA, PA, 'planner'), (tx) =>
        tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                       values (${dek}, ${e.dev}, ${P256}, '\\x01'::bytea, '\\x01'::bytea)`));
    expect(await missing(e.enr)).toEqual([]);
    expect(await activate(e.enr)).toBe(e.dev);
    const a = await audits();
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actor_id: PA, entity_id: e.dev, tenant_id: null });
    expect(a[0]!.meta).toEqual({ outcome: 'rewrapped', enrollment_id: e.enr, data_key_id: KA, witness_device_key_id: DA2 });
    // 끝난 등록에는 낼 수 없다
    await rejects(witnessRewrap(e.enr, DA2, e.fp, KA), 'P0001', /not rewrapping/);
  });
});
