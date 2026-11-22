import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, DA1, DA2, DAP, DB1, KA, KB, OB, P256, PA, SEED_M2, TA, TB } from './fixtures-m2';
import { CA1, CA2, CB1, encHex, FA, SEED_M3 } from './fixtures-m3';
import { INS_LIFE, SEED_M4 } from './fixtures-m4';
import { CLA, SEED_M5, TPL_NL } from './fixtures-m5';
import { DFA, SEED_M6 } from './fixtures-m6';

// 0018: 분실 유예가 끝난 세대의 파기(jobs 경로, bz_jobs → DEFINER). N31 (a) 유예·취소 (b) 재입력 표시 (c) 진행 중 청구·링크 (d) 수치만.
// PA(TA) 세대 1을 파기하고 OB(TB)는 그대로인지 본다.
const u = (n: string) => `00000000-0000-4000-8000-0000000018${n}`;
const KA2 = u('f5'); // PA 두 번째 DEK(KA보다 id가 커서 배치 순서 = KA → KA2)
const CLS = u('c1'); // 보낸 청구(sent)
const CLD = u('c2'); // draft 청구(청구·당사자 민감 필드)
const PARTY = u('b1');
const FS = u('a1'); // 보낸 청구 문서 파일
const FSIG = u('a2'); // CLD 서명 이미지
const SIG = u('b2');
const BOUND = u('d1'); // DA1에 묶인 PA 세션
const hex32 = (b: string) => `'\\x${b.repeat(32)}'`;
const enc = (dek: string) => `'\\x${encHex(dek)}'`;

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5, SEED_M6]) await t.pg.exec(s);
  await t.pg.exec(`
    begin;
    insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values ('${KA2}', '${TA}', '${PA}', 1, 'planner_device');
    insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values
      ('${KA2}', '${DA1}', '${P256}', '\\x01', '\\x01'), ('${KA2}', '${DA2}', '${P256}', '\\x02', '\\x02');
    commit;
    insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
      ('${FS}', '${TA}', '${PA}', 'claim_document', 'doc/s', 'application/pdf', 10, 60, '${KA2}', ${hex32('e1')}),
      ('${FSIG}', '${TA}', '${PA}', 'signature_image', 'sig/d', 'image/png', 10, 60, '${KA2}', ${hex32('e2')});
    insert into app.claim (id, tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name, values_enc, account_enc) values
      ('${CLS}', '${TA}', '${PA}', '${PA}', 'non_life', '${TPL_NL}', 'in_person', '보낸건', ${enc(KA2)}, null),
      ('${CLD}', '${TA}', '${PA}', '${PA}', 'non_life', '${TPL_NL}', 'in_person', '작성중', ${enc(KA2)}, ${enc(KA2)});
    insert into app.claim_party (id, tenant_id, claim_id, role, name, rrn_enc) values ('${PARTY}', '${TA}', '${CLD}', 'insured', '작성중', ${enc(KA2)});
    insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values ('${TA}', '${CLS}', 1, ${INS_LIFE});
    insert into app.signature (id, tenant_id, claim_id, party_role, signer_name, method, image_file_id, stroke_enc, preview_sha256, signed_at) values
      ('${SIG}', '${TA}', '${CLD}', 'claimant', '작성중', 'in_person', '${FSIG}', ${enc(KA2)}, ${hex32('e3')}, now());
    -- 보낸 청구: 상태·문서는 시험용으로 트리거를 끄고 만든다(실제 경로는 crypto 전이·전송)
    set session_replication_role = replica;
    update app.claim set status = 'sent' where id = '${CLS}';
    insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, commitment_verified, generated_by_user_id)
      select '${TA}', id, 'fax_bundle', '${FS}', 1, ${hex32('e4')}, null, '${PA}' from app.claim_target where claim_id = '${CLS}';
    reset session_replication_role;
    -- M2 재현: 주민번호를 저장한 뒤 테넌트가 customer_rrn_storage를 끈 경우. CA2의 medical(KA)과 rrn(KA2)이 다른 배치에 걸린다
    insert into app.tenant_feature_flag (tenant_id, key, enabled) values ('${TA}', 'customer_rrn_storage', true);
    update app.customer set rrn_enc = ${enc(KA2)}, medical_note_enc = ${enc(KA)} where id = '${CA2}';
    update app.tenant_feature_flag set enabled = false where tenant_id = '${TA}' and key = 'customer_rrn_storage';
    -- L1: PA의 DA1에 묶인 세션(선언 때 폐기돼야 함). 시드의 PA 세션 1개는 기기에 묶이지 않았다
    insert into app.auth_session (id, user_id, active_tenant_id, expires_at, device_key_id) values
      ('${BOUND}', '${PA}', '${TA}', now() + interval '30 days', '${DA1}');
  `);
}, 120_000);
afterAll(async () => {
  await t.pg.close();
});

const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
const q1 = async <T>(s: string, p: unknown[] = []) => (await q<T>(s, p))[0]!;
const jobs = <T>(text: string) =>
  asRole(t.db, 'bz_jobs', async (tx) => (await tx.execute<T & Record<string, unknown>>(sql.raw(text))).rows as T[]);
type Begin = { status: string; started: boolean; devices: number; links: number };
type Batch = { tenant_id: string; data_keys: number; records: number; claims: number; files: number; reentries: number };
const begin = (user = PA) => jobs<Begin>(`select * from app.key_shred_begin('${user}', 1)`).then((r) => r[0]!);
const batch = (limit = 100) => jobs<Batch>(`select * from app.key_shred_batch('${PA}', 1, ${limit})`);
const finish = () => jobs<{ status: string; changed: boolean; data_keys: number }>(`select * from app.key_shred_finish('${PA}', 1)`).then((r) => r[0]!);
const due = () => jobs<{ user_id: string; status: string }>(`select * from app.key_shred_due(50)`);
const objects = () => jobs<{ storage_key: string }>(`select * from app.key_shred_objects(100)`).then((r) => r.map((x) => x.storage_key).sort());
const gen = (user = PA) => q1<{ status: string }>(`select status from app.key_generation where user_id = $1 and generation = 1`, [user]);
const declare = () =>
  t.pg.query(`update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours'
              where user_id = $1 and status = 'active'`, [PA]);
/** 시험 전용 시간 이동(0017 테스트와 같은 방식): 트리거를 끈 트랜잭션에서 유예 기한만 지난 시각으로 */
const graceOver = () =>
  t.pg.transaction(async (tx) => {
    await tx.query(`set local session_replication_role = replica`);
    await tx.query(`update app.key_generation set loss_cooldown_until = now() - interval '1 second' where user_id = $1 and generation = 1`, [PA]);
  });
const reentries = () =>
  q<{ entity_type: string; entity_id: string; field: string }>(
    `select entity_type, entity_id::text, field from app.sensitive_reentry where owner_user_id = $1 order by entity_type, field, entity_id`,
    [PA],
  );

describe('파기 함수 권한·유예', () => {
  it('bz_app·bz_crypto는 파기 함수를 부를 수 없다(bz_jobs 전용)', SLOW, async () => {
    for (const role of ['bz_app', 'bz_crypto'] as const)
      await expectPgError(asRole(t.db, role, (tx) => tx.execute(sql`select * from app.key_shred_due(10)`)), '42501');
    expect(await due()).toEqual([]);
  });

  it('active 세대에 begin은 아무것도 바꾸지 않는다, 유예 중에는 할 일 목록에 없고 begin은 유예 미경과로 거부', SLOW, async () => {
    expect(await begin()).toMatchObject({ status: 'active', started: false, devices: 0 });
    await declare();
    expect(await due()).toEqual([]);
    await expect(begin()).rejects.toMatchObject({ cause: { message: expect.stringMatching(/grace period is not over/) } });
    expect((await gen()).status).toBe('loss_pending');
  });

  it('메일 링크 선언(0018 L1): 그 세대 기기에 묶인 세션만 폐기, 취소 링크는 발급 세대가 loss_pending일 때만', SLOW, async () => {
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.key_loss_cancel()`)); // 앞 테스트의 선언 취소
    const h = (b: number) => new Uint8Array(32).fill(b);
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.key_loss_request(${h(0x31)}::bytea)`));
    await asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select * from app.key_loss_declare(${h(0x31)}::bytea, ${h(0x32)}::bytea)`));
    const sessions = await q<{ bound: boolean; reason: string | null }>(
      `select device_key_id is not null bound, revoke_reason reason from app.auth_session where user_id = $1 order by bound`,
      [PA],
    );
    expect(sessions).toEqual([
      { bound: false, reason: null },
      { bound: true, reason: 'key_loss' },
    ]);
    await asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.key_loss_cancel_by_token(${h(0x32)}::bytea)`));
    expect((await gen()).status).toBe('active');
    // 방어 보강: active 세대에 남은 취소 토큰(정상 경로로는 생기지 않음)으로는 아무것도 하지 않는다
    await t.pg.query(`insert into app.key_loss_token (user_id, generation, purpose, token_hash, expires_at)
                      values ($1, 1, 'cancel', $2, now() + interval '1 hour')`, [PA, h(0x33)]);
    await expect(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select app.key_loss_cancel_by_token(${h(0x33)}::bytea)`))).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/nothing to cancel/) },
    });
    await declare();
  });

  it('유예 중 취소하면 세대·기기·DEK가 그대로 유지되고 파기 대상이 아니다', SLOW, async () => {
    await asUser(t.db, PA, (tx) => tx.execute(sql`select app.key_loss_cancel()`));
    expect((await gen()).status).toBe('active');
    expect(await q(`select id from app.device_key where user_id = $1 and status = 'active' order by id`, [PA])).toHaveLength(2);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key where owner_user_id = $1 and status = 'active'`, [PA])).n).toBe(2);
    expect(await begin()).toMatchObject({ status: 'active', started: false });
  });
});

describe('유예가 끝난 세대 파기(N31 (a)~(d))', () => {
  let started: Begin;
  const batches: Batch[][] = [];
  beforeAll(async () => {
    await declare();
    await graceOver();
    expect((await due()).map((d) => [d.user_id, d.status])).toEqual([[PA, 'loss_pending']]);
    started = await begin();
    batches.push(await batch(1), await batch(1), await batch(1));
  }, 120_000);

  it('시작: shredding, 그 세대 기기 전부 폐기(generation_shred) → 래핑본 0, 소유자 청구의 열린 서명 링크 폐기', SLOW, async () => {
    expect(started).toMatchObject({ status: 'shredding', started: true, devices: 3, links: 1, sessions: 1 });
    // H1: 기기에 묶이지 않은 세션까지 PA 세션은 하나도 살아 있지 않다
    expect((await q1<{ n: number }>(`select count(*)::int n from app.auth_session where user_id = $1 and revoked_at is null`, [PA])).n).toBe(0);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.auth_session where user_id = $1 and revoked_at is null`, [OB])).n).toBe(1);
    const devs = await q<{ id: string; status: string; revoke_reason: string }>(
      `select id, status, revoke_reason from app.device_key where id in ($1, $2, $3) order by id`,
      [DA1, DA2, DAP],
    );
    expect(devs.every((d) => d.status === 'revoked' && d.revoke_reason === 'generation_shred')).toBe(true);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key_wrap where data_key_id in ($1, $2)`, [KA, KA2])).n).toBe(0);
    expect((await q1<{ s: string }>(`select status::text s from app.signature_request where claim_id = $1`, [CLA])).s).toBe('revoked');
  });

  it('배치: DEK id 순으로 p_limit개씩, 테넌트별 수치만 돌려주고 끝나면 빈 결과', SLOW, async () => {
    // KA: CA1 medical·계좌, CA2 medical / 재입력 + FA(동의 증빙) / CLA 복귀
    expect(batches[0]).toEqual([{ tenant_id: TA, data_keys: 1, records: 3, claims: 1, files: 3, reentries: 4 }]);
    // KA2: CLD 청구 2·당사자 1·획 1, CA2 rrn(customer_rrn_storage 꺼진 테넌트에서도 배치가 막히지 않는다, M2)
    expect(batches[1]).toEqual([{ tenant_id: TA, data_keys: 1, records: 5, claims: 0, files: 2, reentries: 4 }]);
    expect(await q1(`select rrn_enc is null r, medical_note_enc is null m from app.customer where id = $1`, [CA2])).toEqual({ r: true, m: true });
    expect(batches[2]).toEqual([]);
    for (const r of batches.flat()) for (const [k, v] of Object.entries(r)) if (k !== 'tenant_id') expect(typeof v).toBe('number');
    const keys = await q<{ id: string; status: string }>(`select id, status from app.data_key where id in ($1, $2) order by id`, [KA, KA2]);
    expect(keys.map((k) => k.status)).toEqual(['shredded', 'shredded']);
  });

  it('(c) 진행 중 청구(signed): draft 복귀 → 서명 무효화·문서 무효화(재서명 필요), 이력에 파기 경로 역할', SLOW, async () => {
    expect((await q1<{ s: string }>(`select status::text s from app.claim where id = $1`, [CLA])).s).toBe('draft');
    expect((await q1<{ n: number }>(`select count(*)::int n from app.signature where claim_id = $1 and invalidated_at is null`, [CLA])).n).toBe(0);
    expect((await q1<{ n: number }>(
      `select count(*)::int n from app.claim_document d join app.claim_target x on x.id = d.claim_target_id where x.claim_id = $1 and d.invalidated_at is null`,
      [CLA],
    )).n).toBe(0);
    expect(await q1(`select from_status::text f, to_status::text t, db_role r from app.claim_status_history where claim_id = $1 order by id desc limit 1`, [CLA]))
      .toEqual({ f: 'signed', t: 'draft', r: 'bz_owner' });
  });

  it('(c) draft 청구: 청구·당사자 민감 필드 NULL, 서명은 무효화(재서명 필요, M1)·획 NULL(증거의 다른 열은 유지)', SLOW, async () => {
    expect(await q1(`select values_enc is null v, account_enc is null a, status::text s from app.claim where id = $1`, [CLD])).toEqual({ v: true, a: true, s: 'draft' });
    expect((await q1<{ r: boolean }>(`select rrn_enc is null r from app.claim_party where id = $1`, [PARTY])).r).toBe(true);
    expect(await q1(`select stroke_enc is null s, invalidated_at is null live, signer_name n from app.signature where id = $1`, [SIG])).toEqual({
      s: true,
      live: false,
      n: '작성중',
    });
  });

  it('(c) 보낸 청구(sent): 상태·내용·문서 이력 유지, 문서 파일만 삭제 표시(열람 불가)', SLOW, async () => {
    expect(await q1(`select status::text s, values_enc is not null kept from app.claim where id = $1`, [CLS])).toEqual({ s: 'sent', kept: true });
    expect((await q1<{ n: number }>(
      `select count(*)::int n from app.claim_document d join app.claim_target x on x.id = d.claim_target_id where x.claim_id = $1 and d.invalidated_at is null`,
      [CLS],
    )).n).toBe(1);
    expect((await q1<{ d: boolean }>(`select deleted_at is not null d from app.file_object where id = $1`, [FS])).d).toBe(true);
  });

  it('(b) 고객 민감 필드 NULL·계좌 삭제 표시 + 재입력 표시(재업로드 필요한 파일 포함, 서명 이미지·문서·엑셀 제외)', SLOW, async () => {
    expect((await q1<{ m: boolean }>(`select medical_note_enc is null m from app.customer where id = $1`, [CA1])).m).toBe(true);
    expect((await q1<{ d: boolean }>(`select deleted_at is not null d from app.customer_bank_account where customer_id = $1`, [CA1])).d).toBe(true);
    const bank = (await q1<{ id: string }>(`select id::text id from app.customer_bank_account where customer_id = $1`, [CA1])).id;
    expect(await reentries()).toEqual(
      [
        { entity_type: 'claim', entity_id: CLD, field: 'account_enc' },
        { entity_type: 'claim', entity_id: CLD, field: 'values_enc' },
        { entity_type: 'claim_party', entity_id: PARTY, field: 'rrn_enc' },
        { entity_type: 'customer', entity_id: CA1, field: 'medical_note_enc' },
        { entity_type: 'customer', entity_id: CA2, field: 'medical_note_enc' },
        { entity_type: 'customer', entity_id: CA2, field: 'rrn_enc' },
        { entity_type: 'customer_bank_account', entity_id: bank, field: 'account_enc' },
        { entity_type: 'file_object', entity_id: FA, field: 'content' },
      ],
    );
    expect((await q1<{ n: number }>(`select count(*)::int n from app.sensitive_reentry where lost_generation = 1 and owner_user_id = $1 and lost_data_key_id not in ($2, $3)`, [PA, KA, KA2])).n).toBe(0);
  });

  it('다른 테넌트·다른 사용자(OB, TB)는 그대로', SLOW, async () => {
    expect((await gen(OB)).status).toBe('active');
    expect(await q1(`select status from app.data_key where id = $1`, [KB])).toEqual({ status: 'active' });
    expect(await q1(`select status from app.device_key where id = $1`, [DB1])).toEqual({ status: 'active' });
    expect((await q1<{ m: boolean }>(`select medical_note_enc is not null m from app.customer where id = $1`, [CB1])).m).toBe(true);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.sensitive_reentry where tenant_id = $1`, [TB])).n).toBe(0);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.data_key_wrap where data_key_id = $1`, [KB])).n).toBe(1);
  });

  it('마무리: active DEK 0 → shredded(한 번만 changed), 재실행은 멱등(수치 0·표시 그대로)', SLOW, async () => {
    expect(await finish()).toEqual({ status: 'shredded', changed: true, data_keys: 2 });
    expect(await finish()).toEqual({ status: 'shredded', changed: false, data_keys: 2 });
    const before = await reentries();
    expect(await begin()).toMatchObject({ status: 'shredded', started: false, devices: 0, links: 0 });
    await expect(batch()).rejects.toMatchObject({ cause: { message: expect.stringMatching(/not shredding/) } });
    expect(await reentries()).toEqual(before);
    expect(await due()).toEqual([]);
  });

  it('객체 삭제 목록 = 파기된 DEK의 미정리 파일만, purged 표시는 한 번(살아 있는 DEK 파일은 거부)', SLOW, async () => {
    expect(await objects()).toEqual(['doc/a', 'doc/s', 'k/a', 'k/a2', 'sig/d']);
    const purged = (id: string) => jobs<{ p: boolean }>(`select app.key_shred_object_purged('${id}') p`).then((r) => r[0]!.p);
    expect(await purged(FA)).toBe(true);
    expect(await purged(FA)).toBe(false);
    expect(await purged(DFA)).toBe(true);
    const fb = (await q1<{ id: string }>(`select id::text id from app.file_object where storage_key = 'k/b'`)).id;
    expect(await purged(fb)).toBe(false); // TB·KB(active)
    expect(await objects()).toEqual(['doc/s', 'k/a2', 'sig/d']);
    expect((await q1<{ p: boolean }>(`select purged_at is null p from app.file_object where id = $1`, [fb])).p).toBe(true);
  });

  it('파기 뒤 같은 사용자는 첫 기기 등록으로 다음 세대(2)를 시작할 수 있다(남은 세대가 있으면 여전히 거부)', SLOW, async () => {
    const pk = (b: number) => Uint8Array.from([4, ...new Array<number>(64).fill(b)]);
    const setup = (user: string, b: number) =>
      asUser(t.db, user, (tx) => tx.execute(sql`select app.device_first_setup(${pk(b)}::bytea, ${P256}, 'browser', '새 폰', true)`));
    const dev = (await setup(PA, 0x71)).rows[0] as { device_first_setup: string };
    expect(await q(`select generation, status from app.key_generation where user_id = $1 order by generation`, [PA])).toEqual([
      { generation: 1, status: 'shredded' },
      { generation: 2, status: 'active' },
    ]);
    // M1 회귀: 파기 뒤 draft 청구(CLD)의 같은 역할(claimant)에 새 세대 키로 다시 서명할 수 있다(이전 서명은 무효화됨)
    const KG2 = u('f6');
    const FSIG2 = u('a3');
    await t.pg.exec(`
      begin;
      insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values ('${KG2}', '${TA}', '${PA}', 2, 'planner_device');
      insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values ('${KG2}', '${dev.device_first_setup}', '${P256}', '\\x01', '\\x01');
      commit;
      insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
        ('${FSIG2}', '${TA}', '${PA}', 'signature_image', 'sig/d2', 'image/png', 10, 60, '${KG2}', ${hex32('e5')});
      insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, stroke_enc, preview_sha256, signed_at) values
        ('${TA}', '${CLD}', 'claimant', '작성중', 'in_person', '${FSIG2}', ${enc(KG2)}, ${hex32('e6')}, now());`);
    expect((await q1<{ n: number }>(`select count(*)::int n from app.signature where claim_id = $1 and invalidated_at is null`, [CLD])).n).toBe(1);
    await expect(setup(PA, 0x72)).rejects.toMatchObject({ cause: { message: expect.stringMatching(/already set up/) } });
    await expect(setup(OB, 0x73)).rejects.toMatchObject({ cause: { message: expect.stringMatching(/already set up/) } });
  });
});

describe('파기 예외의 범위', () => {
  it('서명 획 NULL은 파기 중 세대의 DEK일 때 파기 함수(bz_owner)만 — 그 밖의 UPDATE는 여전히 거부', SLOW, async () => {
    const sigB = (await q1<{ id: string }>(`select id::text id from app.signature where tenant_id = $1 limit 1`, [TB])).id;
    await expect(t.pg.query(`update app.signature set stroke_enc = null where id = $1`, [sigB])).rejects.toMatchObject({
      message: expect.stringMatching(/signature is immutable/),
    });
  });
});
