import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, ctx, DA1, DA2, inTenant, KA, KB, OB, P256, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, encHex, FA, SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { CLA, SEED_M5, TPL_NL } from './fixtures-m5';

// 0025(D-055, T1-4 M3): 승인 기기가 열 수 없는 DEK(N1)를 새 기기에 대해 '복구 불가'로 표식 + 재입력 표시 → 활성화 허용.
// PA: active DA1·DA2, KA = DA1·DA2에 래핑된 DEK(고객 CA1 진료 메모·계좌, 고객 서류 FA, draft 청구 CLD·서명 대기 청구 CLA values_enc에 쓰임).
// 승인 기기 소지 증명(c)은 API가 대조한다(back/api/test/device-enrollment.test.ts). 여기서는 DB가 강제하는 범위·표식·누락 검사를 본다.
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
  // 청구 민감 값도 KA로(트리거를 끈 시드 전용 문장, 실제 경로는 PUT sensitive). CLA = awaiting_signature, CLD = draft
  await t.pg.exec(`insert into app.claim (id, tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name)
      values ('${CLD}', '${TA}', '${PA}', '${PA}', 'non_life', '${TPL_NL}', 'in_person', '작성중');
    set session_replication_role = replica;
    update app.claim set values_enc = '\\x${encHex(KA)}' where id in ('${CLA}', '${CLD}');
    reset session_replication_role;`);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
const h32 = (b: number) => new Uint8Array(32).fill(b);
const sha256 = async (u: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', u));
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
const q1 = async <T>(s: string, p: unknown[] = []) => (await q<T>(s, p))[0]!;

/** 새 기기 등록 요청 → approver가 코드 대조 → 지문 확인(rewrapping) */
async function enrollment(key: number, approver: string) {
  const k = pk(key);
  const r = await asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ enrollment_id: string; device_key_id: string }>(
      sql`select * from app.device_enroll_request(${k}::bytea, ${P256}, 'browser', '새 폰', true, ${h32(key)}::bytea)`,
    )).rows[0]!,
  );
  await asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.device_enroll_verify_code(${approver}, ${h32(key)}::bytea)`));
  await asUser(t.db, PA, async (tx) => tx.execute(sql`select * from app.device_enroll_confirm(${r.enrollment_id}, ${approver}, ${await sha256(k)}::bytea)`));
  return { enr: r.enrollment_id, dev: r.device_key_id };
}
type Skip = { outcome: string; reentries: number; deferred: number };
const CLD = '00000000-0000-4000-8000-000000002503';
const skip = (enr: string, approver: string, dek: string, user = PA) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<Skip>(sql`select * from app.device_enroll_skip_unrecoverable(${enr}, ${approver}, ${dek})`)).rows[0]!,
  );
/** 같은 등록의 다른 active 기기(증인)가 열 수 없다고 알림 */
const report = (enr: string, device: string, dek: string, user = PA) =>
  asUser(t.db, user, async (tx) =>
    (await tx.execute<{ ok: boolean }>(sql`select app.device_enroll_report_unopenable(${enr}, ${device}, ${dek}) ok`)).rows[0]!.ok,
  );
const activate = (enr: string) =>
  asUser(t.db, PA, async (tx) => (await tx.execute<{ d: string }>(sql`select app.device_enroll_activate(${enr})::text d`)).rows[0]!.d);
const missing = (enr: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ data_key_id: string }>(sql`select * from app.device_enroll_missing(${enr}, null, 100)`)).rows.map((r) => r.data_key_id),
  );
const progress = (enr: string) =>
  asUser(t.db, PA, async (tx) =>
    (await tx.execute<{ rewrap_total: number; rewrap_done: number }>(sql`select * from app.device_enroll_progress(${enr})`)).rows[0]!,
  );
const wrap = (dek: string, device: string) =>
  inTenant(t.db, ctx(TA, PA, 'planner'), (tx) =>
    tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                   values (${dek}, ${device}, ${P256}, '\\x01'::bytea, '\\x01'::bytea)`));
const marks = (dek: string) =>
  q<{ device_key_id: string; kind: string; enrollment_id: string }>(
    `select device_key_id::text, kind, enrollment_id::text from app.data_key_unrecoverable where data_key_id = $1
      order by kind, device_key_id, enrollment_id`,
    [dek],
  );
const by = (a: { kind: string; device_key_id: string; enrollment_id: string }, b: typeof a) =>
  `${a.kind}${a.device_key_id}${a.enrollment_id}` < `${b.kind}${b.device_key_id}${b.enrollment_id}` ? -1 : 1;
const reentries = (dek: string) =>
  q<{ entity_type: string; entity_id: string; field: string }>(
    `select entity_type, entity_id::text, field from app.sensitive_reentry where lost_data_key_id = $1 and resolved_at is null
      order by entity_type, field`,
    [dek],
  );
const skipAudits = () =>
  q<{ actor_id: string; entity_id: string; tenant_id: string | null; meta: Record<string, unknown> }>(
    `select actor_id::text, entity_id::text, tenant_id::text, meta from audit.audit_log where action = 'device_rewrap_skip' order by id`,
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

/** 정상 DEK(DA1·DA2 래핑) */
const K2 = '00000000-0000-4000-8000-000000002502';

describe('0025 skip-unrecoverable', () => {
  let e1: { enr: string; dev: string };
  let e2: { enr: string; dev: string };

  it('권한·범위: 컨텍스트 없음·남의 등록·승인 기기 아닌 기기·남의 DEK·다른 앱 역할은 거부', SLOW, async () => {
    await t.pg.exec(`begin;
      insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values ('${K2}', '${TA}', '${PA}', 1, 'planner_device');
      insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values
        ('${K2}', '${DA1}', '${P256}', '\\x05', '\\x05'), ('${K2}', '${DA2}', '${P256}', '\\x06', '\\x06');
      commit;`);
    e1 = await enrollment(61, DA1);
    await expectPgError(
      asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select * from app.device_enroll_skip_unrecoverable(${e1.enr}, ${DA1}, ${KA})`)),
      'P0001',
    );
    await rejects(skip(e1.enr, DA1, KA, OB), 'P0001', /enrollment not found/);
    await rejects(skip(e1.enr, DA2, KA), 'P0001', /not rewrapping by this device/);
    await rejects(skip(e1.enr, DA1, KB), 'P0001', /not an active key of this generation/);
    for (const role of ['bz_crypto', 'bz_jobs', 'bz_operator'] as const)
      await expectPgError(
        asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.device_enroll_skip_unrecoverable(${e1.enr}, ${DA1}, ${KA})`), role),
        '42501',
      );
    const fn = await q1<{ definer: boolean; cfg: string[]; owner: string; pub: boolean }>(
      `select p.prosecdef definer, p.proconfig cfg, pg_get_userbyid(p.proowner) owner,
              has_function_privilege('public', p.oid, 'EXECUTE') pub
         from pg_proc p where p.oid = 'app.device_enroll_skip_unrecoverable(uuid, uuid, uuid)'::regprocedure`,
    );
    expect(fn).toEqual({ definer: true, cfg: ['search_path=pg_catalog, pg_temp'], owner: 'bz_owner', pub: false });
    expect(await marks(KA)).toEqual([]);
  });

  it('다른 active 기기(DA2)에 열어 볼 래핑본이 있으면 건너뛰지 않는다(other_device). 승인 기기 알림만 남고 활성화는 여전히 거부', SLOW, async () => {
    expect(await skip(e1.enr, DA1, KA)).toEqual({ outcome: 'other_device', reentries: 0, deferred: 0 });
    expect(await marks(KA)).toEqual([{ device_key_id: DA1, kind: 'approver_unopenable', enrollment_id: e1.enr }]);
    // L3: 같은 요청의 재시도는 결과가 같고 감사를 다시 남기지 않는다
    expect(await skip(e1.enr, DA1, KA)).toEqual({ outcome: 'other_device', reentries: 0, deferred: 0 });
    expect(await reentries(KA)).toEqual([]);
    expect(await missing(e1.enr)).toContain(KA);
    await wrap(K2, e1.dev);
    await rejects(activate(e1.enr), 'P0001', /1 data key\(s\) not rewrapped/);
    const a = await skipAudits();
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actor_id: PA, entity_id: e1.dev, tenant_id: null });
    expect(a[0]!.meta).toEqual({ outcome: 'other_device', enrollment_id: e1.enr, data_key_id: KA, approver_device_key_id: DA1 });
  });

  it('L2: DA2로 새 등록 → 지난 등록(e1)의 DA1 알림은 효력이 없어 다시 거부. 같은 등록에서 DA1이 증인으로 알리면 건너뛰기 → 표식 + 재입력 표시(L1: draft 청구만, 비-draft는 보류 수) + 감사', SLOW, async () => {
    e2 = await enrollment(62, DA2); // 새 요청이 e1을 취소한다
    expect((await q1<{ s: string }>(`select status s from app.device_enrollment where id = $1`, [e1.enr])).s).toBe('cancelled');
    expect(await missing(e2.enr)).toEqual([KA, K2].sort());
    expect(await skip(e2.enr, DA2, KA)).toEqual({ outcome: 'other_device', reentries: 0, deferred: 0 });
    // 증인 검사: 승인 기기·새 기기·남의 사용자는 증인이 될 수 없고, 승인 기기가 알리지 않은 DEK는 거부
    await rejects(report(e2.enr, DA2, KA), 'P0001', /witness must be another active device/);
    await rejects(report(e2.enr, e2.dev, KA), 'P0001', /witness must be another active device/);
    await rejects(report(e2.enr, DA1, K2), 'P0001', /not reported unopenable by the approver/);
    await rejects(report(e2.enr, DA1, KA, OB), 'P0001', /enrollment not found/);
    // 증인 확인 목록: DA1(래핑본 있음)에는 KA, 승인 기기 DA2에는 빈 목록
    const items = (device: string) =>
      asUser(t.db, PA, async (tx) =>
        (await tx.execute<{ enrollment_id: string; data_key_id: string; tenant_id: string }>(
          sql`select * from app.device_enroll_witness_items(${device})`,
        )).rows,
      );
    expect(await items(DA1)).toEqual([{ enrollment_id: e2.enr, data_key_id: KA, tenant_id: TA }]);
    expect(await items(DA2)).toEqual([]);
    expect(await report(e2.enr, DA1, KA)).toBe(true);
    expect(await items(DA1)).toEqual([]);
    expect(await report(e2.enr, DA1, KA)).toBe(false); // 멱등(감사 추가 없음)
    expect(await skip(e2.enr, DA2, KA)).toEqual({ outcome: 'skipped', reentries: 4, deferred: 1 });
    expect((await marks(KA)).sort(by)).toEqual(
      [
        { device_key_id: DA1, kind: 'approver_unopenable', enrollment_id: e1.enr },
        { device_key_id: DA1, kind: 'witness_unopenable', enrollment_id: e2.enr },
        { device_key_id: DA2, kind: 'approver_unopenable', enrollment_id: e2.enr },
        { device_key_id: e2.dev, kind: 'enroll_skipped', enrollment_id: e2.enr },
      ].sort(by),
    );
    // 정상 래핑본과 섞이지 않는다: 새 기기 앞 래핑본 행은 없다
    expect(await q(`select 1 from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [KA, e2.dev])).toEqual([]);
    const rs = await reentries(KA);
    expect(rs.map((r) => `${r.entity_type}.${r.field}`)).toEqual([
      'claim.values_enc',
      'customer.medical_note_enc',
      'customer_bank_account.account_enc',
      'file_object.content',
    ]);
    expect(rs.find((r) => r.entity_type === 'customer')!.entity_id).toBe(CA1);
    expect(rs.find((r) => r.entity_type === 'file_object')!.entity_id).toBe(FA);
    // L1: draft 청구(CLD)만 표시하고, 서명 대기 청구(CLA)는 표시하지 않는다(보류 1)
    expect(rs.find((r) => r.entity_type === 'claim')!.entity_id).toBe(CLD);
    expect(rs.some((r) => r.entity_id === CLA)).toBe(false);
    expect((await q1<{ s: string }>(`select status s from app.claim where id = $1`, [CLA])).s).toBe('awaiting_signature');
    const outcomes = (await skipAudits()).map((x) => x.meta.outcome);
    expect(outcomes).toEqual(['other_device', 'other_device', 'witness', 'skipped']);
    expect(await missing(e2.enr)).toEqual([K2]);
    const p = await progress(e2.enr);
    expect(p.rewrap_total - p.rewrap_done).toBe(1);
    const a = (await skipAudits()).at(-1)!;
    expect(a.meta).toEqual({ outcome: 'skipped', enrollment_id: e2.enr, data_key_id: KA, approver_device_key_id: DA2, reentries: 4, deferred: 1 });
    expect(JSON.stringify(a.meta)).not.toMatch(/김고객|\\x|enc/i);
  });

  it('재시도는 멱등(skipped, 재입력 0), 이미 재래핑한 DEK는 건너뛸 수 없다 → 나머지 재래핑 후 활성화, 이후 새 DEK는 새 기기까지 래핑해야 한다', SLOW, async () => {
    expect(await skip(e2.enr, DA2, KA)).toEqual({ outcome: 'skipped', reentries: 0, deferred: 0 });
    expect(await reentries(KA)).toHaveLength(4);
    await rejects(activate(e2.enr), 'P0001', /1 data key\(s\) not rewrapped/);
    await wrap(K2, e2.dev);
    await rejects(skip(e2.enr, DA2, K2), 'P0001', /already rewrapped/);
    expect(await activate(e2.enr)).toBe(e2.dev);
    const e = await q1<{ s: string; t: number; d: number }>(`select status s, rewrap_total t, rewrap_done d from app.device_enrollment where id = $1`, [e2.enr]);
    expect(e).toEqual({ s: 'done', t: 2, d: 2 });
    await rejects(skip(e2.enr, DA2, KA), 'P0001', /not rewrapping/);
  });

  it('표식 표: 본인만 읽고 앱 역할은 쓸 수 없다. 재입력 표시는 표식 없는 살아 있는 DEK에 넣을 수 없다(0018 규칙 유지)', SLOW, async () => {
    expect(await asUser(t.db, PA, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int n from app.data_key_unrecoverable`)).rows[0]!.n)).toBe(4);
    expect(await asUser(t.db, OB, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int n from app.data_key_unrecoverable`)).rows[0]!.n)).toBe(0);
    await expectPgError(
      asUser(t.db, PA, (tx) =>
        tx.execute(sql`insert into app.data_key_unrecoverable (data_key_id, device_key_id, owner_user_id, kind, enrollment_id)
                       values (${K2}, ${DA1}, ${PA}, 'enroll_skipped', ${e2.enr})`)),
      '42501',
    );
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`delete from app.data_key_unrecoverable`)), '42501');
    await rejects(
      t.pg.query(`insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
                  values ($1, $2, 'customer', $3, 'rrn_enc', $4, 1)`, [TA, PA, CA1, K2]),
      'P0001',
      /not being shredded/,
    );
  });

  it('분실 유예 중(세대 loss_pending)에는 건너뛸 수 없다', SLOW, async () => {
    const e3 = await enrollment(63, DA1).catch((x: unknown) => x);
    // 이미 active 3대(DA1·DA2·e2.dev)라 등록 요청 자체가 상한으로 막힌다 → 상한 규칙과 충돌 없음
    expect(String((e3 as { cause?: { message?: string } }).cause?.message ?? e3)).toMatch(/device limit/);
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.device_revoke(${e2.dev}, 'user_revoked')`));
    const e4 = await enrollment(64, DA1);
    await t.pg.query(`update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours'
                      where user_id = $1 and status = 'active'`, [PA]);
    await rejects(skip(e4.enr, DA1, KA), 'P0001', /key generation is not active/);
    await t.pg.query(`update app.key_generation set status = 'active', loss_declared_at = null, loss_cooldown_until = null where user_id = $1`, [PA]);
  });
});
