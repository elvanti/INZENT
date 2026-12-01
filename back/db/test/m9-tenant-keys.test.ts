import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, KA, OB, PA, SEED_M2, TA, TB } from './fixtures-m2';
import { CA1, CB1, encBlob, SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { CLA, SEED_M5 } from './fixtures-m5';

// 0030(SE-04, schema v1.3 §11-1): data_key 테넌트 키화·assert_dek_tenant·file_key_enc·sigreq_submit 서버 경로.
let t: TestDb;
const KEK = 7; // ref.kms_key_version id (tenant_kek)
const planner = ctx(TA, PA, 'planner');
const ownerB = ctx(TB, OB, 'owner');
const W = new Uint8Array([1, 2, 3, 4]); // 가짜 KEK 래핑본
/** field type 9(file_key) 봉투 모양 */
const fileKeyHex = (dek: string) => `425a010109${dek.replace(/-/g, '')}${'00'.repeat(28)}`;
const fileKey = (dek: string) => Uint8Array.from(fileKeyHex(dek).match(/../g)!.map((b) => parseInt(b, 16)));

const ensure = (c: typeof planner, purpose: string, id: string, tenant = c.tenantId, ver = KEK) =>
  inTenant(
    t.db,
    c,
    async (tx) =>
      (await tx.execute<{ id: string }>(sql`select id from app.tenant_key_ensure(${tenant}::uuid, ${purpose}, ${id}::uuid, ${W}::bytea, ${ver}::smallint)`))
        .rows[0]!.id,
    'bz_crypto',
  );

let DEK_A: string; // TA field
let IDX_A: string; // TA index
let DEK_B: string; // TB field
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
  await t.pg.query(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values ($1, 'tenant_kek', 'local', 'active'), (8, 'tenant_kek', 'old', 'retired')`, [KEK]);
  await t.pg.query(`update app.customer set birth_date = '1990-01-01' where id = $1`, [CA1]);
  DEK_A = await ensure(planner, 'field', crypto.randomUUID());
  IDX_A = await ensure(planner, 'index', crypto.randomUUID());
  DEK_B = await ensure(ownerB, 'field', crypto.randomUUID());
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

describe('테넌트 키 만들기(tenant_key_ensure)', () => {
  it('scope tenant·server 행을 만들고, active 가 있으면 새 id 를 버리고 그 행을 돌려준다', SLOW, async () => {
    expect(await ensure(planner, 'field', crypto.randomUUID())).toBe(DEK_A);
    const r = await t.pg.query(`select scope, purpose, owner_user_id, generation, created_by, kms_key_version from app.data_key where id = $1`, [DEK_A]);
    expect(r.rows[0]).toEqual({ scope: 'tenant', purpose: 'field', owner_user_id: null, generation: null, created_by: 'server', kms_key_version: KEK });
    expect(IDX_A).not.toBe(DEK_A);
  });

  it('다른 테넌트·모르는 용도·active 아닌 KEK 버전 거부, bz_app 실행 불가', SLOW, async () => {
    await expectPgError(ensure(planner, 'field', crypto.randomUUID(), TB), 'P0001');
    await expectPgError(ensure(planner, 'rrn', crypto.randomUUID()), 'P0001');
    await expectPgError(ensure(planner, 'field', crypto.randomUUID(), TA, 8), 'P0001');
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`select app.tenant_key_ensure(${TA}::uuid, 'field', gen_random_uuid(), '\\x01'::bytea, 7::smallint)`)),
      '42501',
    );
  });

  it('모양 검사: 테넌트 행에 소유자, 옛 행에 래핑본이 있으면 거부. 테넌트·용도마다 active 하나', SLOW, async () => {
    await expectPgError(
      t.pg.query(`insert into app.data_key (tenant_id, owner_user_id, scope, purpose, wrapped_kek, kms_key_version, created_by)
                  values ($1, $2, 'tenant', 'field', '\\x01', $3, 'server')`, [TA, PA, KEK]),
      '23514',
    );
    await expectPgError(
      t.pg.query(`insert into app.data_key (tenant_id, owner_user_id, generation, wrapped_kek, created_by) values ($1, $2, 1, '\\x01', 'planner_device')`, [TA, PA]),
      '23514',
    );
    await expectPgError(
      t.pg.query(`insert into app.data_key (tenant_id, scope, purpose, wrapped_kek, kms_key_version, created_by) values ($1, 'tenant', 'field', '\\x01', $2, 'server')`, [TA, KEK]),
      '23505',
    );
  });

  it('감사: 생성은 tenant_key_create 1건(경합에서 진 호출은 없음), 재래핑·상태 전이도 테넌트 체인에 남는다', SLOW, async () => {
    const rows = async (id: string) =>
      (
        await t.pg.query<{ action: string; purpose: string; meta: Record<string, unknown>; chain_id: string }>(
          `select action, purpose, meta, chain_id::text from audit.audit_log where entity_type = 'data_key' and entity_id = $1 order by id`,
          [id],
        )
      ).rows;
    expect(await rows(DEK_A)).toEqual([{ action: 'tenant_key_create', purpose: 'field', meta: { kms_key_version: KEK, status: 'active' }, chain_id: TA }]);
    const k = await ensure(ownerB, 'index', crypto.randomUUID());
    await t.pg.query(`update app.data_key set wrapped_kek = '\\x09', kms_key_version = 8 where id = $1`, [k]);
    await t.pg.query(`update app.data_key set status = 'retiring' where id = $1`, [k]);
    expect((await rows(k)).map((r) => [r.action, r.meta])).toEqual([
      ['tenant_key_create', { kms_key_version: KEK, status: 'active' }],
      ['tenant_key_rewrap', { from_kms_key_version: KEK, kms_key_version: 8 }],
      ['tenant_key_status', { from: 'active', to: 'retiring' }],
    ]);
    // 기기 래핑 DEK 행 변경은 이 감사 대상이 아니다
    expect(await rows(KA)).toEqual([]);
    // 체인 순번이 끊기지 않는다
    const seq = await t.pg.query<{ gap: number }>(
      `select count(*)::int gap from (select chain_seq - lag(chain_seq) over (order by chain_seq) d from audit.audit_log where chain_id = $1) x where d <> 1`,
      [TB],
    );
    expect(seq.rows[0]!.gap).toBe(0);
  });

  it('bz_app 은 테넌트 키를 직접 만들 수 없다(scope 열 INSERT 권한 없음)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`insert into app.data_key (tenant_id, scope, created_by) values (${TA}, 'tenant', 'server')`)),
      '42501',
    );
  });
});

describe('열 권한·RLS', () => {
  it('bz_app 은 wrapped_kek·file_key_enc 를 읽지 못하고 나머지 열은 읽는다. bz_crypto 는 래핑본을 읽는다', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select wrapped_kek from app.data_key`)), '42501');
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select file_key_enc from app.file_object`)), '42501');
    const r = await inTenant(t.db, planner, (tx) => tx.execute<{ scope: string }>(sql`select scope from app.data_key where id = ${DEK_A}`));
    expect(r.rows).toEqual([{ scope: 'tenant' }]);
    const c = await inTenant(t.db, planner, (tx) => tx.execute<{ n: number }>(sql`select octet_length(wrapped_kek) n from app.data_key where id = ${DEK_A}`), 'bz_crypto');
    expect(c.rows).toEqual([{ n: 4 }]);
  });

  it('다른 테넌트의 테넌트 키는 보이지 않는다', SLOW, async () => {
    const r = await inTenant(t.db, ownerB, (tx) => tx.execute<{ t: string }>(sql`select distinct tenant_id::text t from app.data_key where scope = 'tenant'`), 'bz_crypto');
    expect(r.rows).toEqual([{ t: TB }]);
  });
});

describe('DEK 쓰기 검사(assert_dek_tenant)', () => {
  const setNote = (c: typeof planner, customer: string, dek: string) =>
    inTenant(t.db, c, (tx) => tx.execute(sql`update app.customer set medical_note_enc = ${encBlob(dek)}::bytea where id = ${customer}`));

  it('기기 래핑 DEK·다른 테넌트 DEK·색인 키·active 아닌 키는 assert_dek_tenant 가 거부한다', SLOW, async () => {
    const call = (dek: string, tenant = TA) =>
      inTenant(t.db, planner, (tx) => tx.execute(sql`select app.assert_dek_tenant(${dek}::uuid, ${tenant}::uuid, 'x')`), 'bz_crypto');
    // bz_crypto 는 실행 권한이 없다(트리거·DEFINER 함수 안에서만 쓴다)
    await expectPgError(call(DEK_A), '42501');
    const asOwner = (dek: string, tenant = TA) =>
      t.pg.transaction(async (tx) => {
        await tx.query(`select set_config('app.tenant_id', $1, true)`, [TA]);
        await tx.query(`select app.assert_dek_tenant($1::uuid, $2::uuid, 'x')`, [dek, tenant]);
      });
    await asOwner(DEK_A);
    await expectPgError(asOwner(KA), 'P0001');
    await expectPgError(asOwner(DEK_B), 'P0001');
    await expectPgError(asOwner(IDX_A), 'P0001');
    await expectPgError(asOwner(DEK_A, TB), 'P0001');
  });

  it('민감 필드 쓰기: 같은 테넌트 DEK 통과, 다른 테넌트 DEK·색인 키 거부', SLOW, async () => {
    await setNote(planner, CA1, DEK_A);
    await expectPgError(setNote(planner, CA1, DEK_B), 'P0001');
    await expectPgError(setNote(planner, CA1, IDX_A), 'P0001');
    await setNote(ownerB, CB1, DEK_B);
  });

  it('전환기(SE-20까지): 기존 트리거의 기기 래핑 DEK 경로는 0017 규칙 그대로 동작', SLOW, async () => {
    await setNote(planner, CA1, KA);
  });

  it('retiring 이 된 테넌트 DEK 로는 새로 쓰지 못한다', SLOW, async () => {
    const old = crypto.randomUUID();
    await t.pg.query(`insert into app.data_key (id, tenant_id, scope, purpose, wrapped_kek, kms_key_version, created_by, status)
                      values ($1, $2, 'tenant', 'field', '\\x01', $3, 'server', 'retiring')`, [old, TA, KEK]);
    await expectPgError(setNote(planner, CA1, old), 'P0001');
  });
});

describe('파일 키(file_key_enc)', () => {
  const ins = (dek: string, fk: Uint8Array | null) =>
    inTenant(t.db, planner, (tx) =>
      tx.execute(sql`insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher, file_key_enc)
                     values (${TA}, ${PA}, 'claim_attachment', ${'k/' + crypto.randomUUID()}, 'image/jpeg', 1, 50, ${dek}, ${new Uint8Array(32)}::bytea, ${fk}::bytea)`),
    );

  it('테넌트 DEK 파일은 같은 DEK·field type 9 봉투가 필수, 기기 래핑 DEK 파일은 봉투 없음', SLOW, async () => {
    await ins(DEK_A, fileKey(DEK_A));
    await expectPgError(ins(DEK_A, null), 'P0001');
    await expectPgError(ins(DEK_A, fileKey(KA)), '23514');
    await expectPgError(ins(DEK_A, encBlob(DEK_A)), '23514'); // field type 1
    await expectPgError(ins(DEK_B, fileKey(DEK_B)), 'P0001');
    await ins(KA, null);
    await expectPgError(ins(KA, fileKey(KA)), 'P0001');
  });
});

describe('고객 공개 서명 제출 서버 경로(sigreq_submit 3인자)', () => {
  const H = (b: string) => Buffer.from(b.repeat(32), 'hex');
  const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
  const sigs = (dek: string) =>
    JSON.stringify([
      { role: 'insured', signer_name: '김고객', preview_sha256: 'aa'.repeat(32), storage_key: `t/x/${crypto.randomUUID()}`, mime: 'image/png',
        size_bytes: 10, cipher_bytes: 60, sha256_cipher: 'bb'.repeat(32), file_key_enc: fileKeyHex(dek) },
    ]);
  const submit = (h: Buffer, dek: string) =>
    app(async (tx) => (await tx.execute<{ claim_status: string }>(sql`select * from app.sigreq_submit(${h}::bytea, ${dek}::uuid, ${sigs(dek)}::jsonb)`)).rows[0]!);

  it('테넌트 DEK 로 제출 → signed, 새 DEK·래핑본 없음, 파일에 파일 키 봉투. 기기 래핑 DEK·다른 테넌트 DEK 거부', SLOW, async () => {
    const tok = H('aa'); // fixtures-m5: CLA 링크
    await app((tx) => tx.execute(sql`select * from app.sigreq_open(${tok}::bytea)`));
    await app((tx) => tx.execute(sql`select * from app.sigreq_verify(${tok}::bytea, '1990-01-01'::date)`));
    const keys0 = (await t.pg.query<{ n: number }>(`select count(*)::int n from app.data_key`)).rows[0]!.n;
    await expectPgError(submit(tok, KA), 'P0001');
    await expectPgError(submit(tok, DEK_B), 'P0001');
    expect(await submit(tok, DEK_A)).toMatchObject({ claim_status: 'signed' });
    const a = await t.pg.query<{ meta: { path?: string } }>(`select meta from audit.audit_log where action = 'sigreq_submit' order by id desc limit 1`);
    expect(a.rows[0]!.meta.path).toBe('server');
    expect((await t.pg.query<{ n: number }>(`select count(*)::int n from app.data_key`)).rows[0]!.n).toBe(keys0);
    const f = await t.pg.query<{ dek: string; fk: boolean }>(
      `select f.data_key_id::text dek, f.file_key_enc is not null fk from app.signature s join app.file_object f on f.id = s.image_file_id
        where s.claim_id = $1 and s.method = 'untact'`,
      [CLA],
    );
    expect(f.rows).toEqual([{ dek: DEK_A, fk: true }]);
  });
});
