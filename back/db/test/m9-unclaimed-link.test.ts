import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { affected, asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, asUser, ctx, DA1, DA2, inTenant, KA, OB, P256, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { CA1, CA2, DOC, SEED_M3 } from './fixtures-m3';

// 0049: 미청구 조회 링크(고객 공개 경로, 토큰만)와 고객별 결정 묶음.
let t: TestDb;
const u = (x: string) => `00000000-0000-4000-8000-0000000000${x}`;
const MORE_DOCS = { unique_id: u('e2'), sensitive: u('e3'), third_party: u('e4'), claim_delegation: u('e5') };
const ALL_DOCS = [DOC, ...Object.values(MORE_DOCS)];
const consent = (h: Buffer) =>
  app((tx) => tx.execute(sql`select app.unclaimed_consent(${h}::bytea, ${`{${ALL_DOCS.join(',')}}`}::uuid[])`));
const H = (b: string) => Buffer.from(b.repeat(32), 'hex');
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
const planner = <T>(fn: Parameters<typeof inTenant<T>>[2]) => inTenant<T>(t.db, ctx(TA, PA, 'planner'), fn);
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3]) await t.pg.exec(s);
  await t.pg.query(`update app.customer set birth_date = '1990-01-01' where id in ($1, $2)`, [CA1, CA2]);
  // 0055: 링크 1개에 쿠폰 1장(쿠폰 규칙 자체는 m9-unclaimed-coupon 이 본다)
  await t.pg.query(`insert into app.coupon_wallet (tenant_id, user_id, balance) values ($1, $2, 100)`, [TA, PA]);
  // 0052: 중계·제출은 동의서 5종이 유효할 때만 받는다 — 수집·이용(DOC)은 fixture, 나머지 4종을 넣는다
  for (const [type, id] of Object.entries(MORE_DOCS))
    await t.pg.query(
      `insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, body_text, effective_at)
       values ($1, $2, 'v1', sha256(convert_to($3, 'UTF8')), $4, $3, '2026-01-01')`,
      [id, type, `${type} 본문`, `seed:legal/${type}/v1`],
    );
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const issue = (customer: string, tok: Buffer) =>
  planner(async (tx) =>
    (
      await tx.execute<{ id: string }>(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
        values (${TA}, ${customer}, ${tok}::bytea, now() + interval '3 days', ${PA}) returning id`)
    ).rows[0]!.id,
  );
const open = (h: Buffer) =>
  app(async (tx) =>
    (await tx.execute<{ status: string; customer_name_masked: string; remaining_attempts: number; verified: boolean }>(sql`select * from app.unclaimed_open(${h}::bytea)`)).rows[0]!,
  );
const verify = (h: Buffer, d: string) =>
  app(async (tx) => (await tx.execute<{ ok: boolean; status: string; remaining_attempts: number }>(sql`select * from app.unclaimed_verify(${h}::bytea, ${d}::date)`)).rows[0]!);
const keys = (h: Buffer) => app(async (tx) => (await tx.execute<{ tenant_id: string; device_key_id: string; generation: number }>(sql`select * from app.unclaimed_recipient_keys(${h}::bytea)`)).rows);
const countCall = (h: Buffer, api: string, twoWay = false) => app((tx) => tx.execute(sql`select app.unclaimed_count_call(${h}::bytea, ${api}, ${twoWay})`));
const settle = (h: Buffer) => app(async (tx) => (await tx.execute<{ s: string }>(sql`select app.unclaimed_settle(${h}::bytea) s`)).rows[0]!.s);
const submit = (h: Buffer, dek = crypto.randomUUID()) =>
  app((tx) =>
    tx.execute(sql`select app.unclaimed_submit(${h}::bytea, ${dek}::uuid, 1,
      ${JSON.stringify([DA1, DA2].map((d) => ({ device_key_id: d, alg: P256, enc: '01', wrapped_dek: '02' })))}::jsonb,
      ${JSON.stringify({ storage_key: `t/x/${crypto.randomUUID()}`, mime: 'application/json', size_bytes: 10, cipher_bytes: 60, sha256_cipher: 'bb'.repeat(32) })}::jsonb)`),
  );
const statusOf = async (h: Buffer) => (await t.pg.query<{ s: string }>(`select status::text s from app.unclaimed_request where token_hash = $1`, [h])).rows[0]!.s;

describe('미청구 조회 링크 공개 경로(0049)', () => {
  const tok = H('a1');

  it('설계사가 발급 → 열람(가린 이름) → 틀린 생년월일 4회 + 맞음 → 확인', SLOW, async () => {
    await issue(CA1, tok);
    expect(await open(tok)).toEqual({ status: 'opened', customer_name_masked: '김**', expires_at: expect.anything(), remaining_attempts: 5, verified: false });
    await expectPgError(countCall(tok, 'medical'), 'P0001'); // 확인 전 CODEF 호출 불가
    await expectPgError(keys(tok), 'P0001');
    for (let i = 0; i < 4; i++) expect(await verify(tok, '1991-01-01')).toEqual({ ok: false, status: 'opened', remaining_attempts: 4 - i });
    expect(await verify(tok, '1990-01-01')).toEqual({ ok: true, status: 'opened', remaining_attempts: 1 });
    expect((await open(tok)).verified).toBe(true);
    // 확인된 링크는 틀린 날짜로도 시도가 줄거나 잠기지 않는다(감사도 더 남기지 않는다 — 제출 테스트의 감사 순서가 확인한다)
    for (let i = 0; i < 2; i++) expect(await verify(tok, '1991-01-01')).toEqual({ ok: true, status: 'opened', remaining_attempts: 1 });
    expect(await statusOf(tok)).toBe('opened');
    // 0052: 확인했어도 동의서 5종이 유효하지 않으면 중계·제출 불가(화면을 건너뛴 직접 호출)
    await expectPgError(countCall(tok, 'medical'), 'P0001');
    await expectPgError(submit(tok), 'P0001');
    await consent(tok);
  });

  // 0050: 1차 6회(본인인증 필요 시 화면이 바로 다시 불러 한 번 로그인에 2회를 쓴다)
  it('CODEF 호출 상한: API별 1차 6회·2way 10회, 모르는 API는 거부', SLOW, async () => {
    for (let i = 0; i < 6; i++) await countCall(tok, 'medical');
    await expectPgError(countCall(tok, 'medical'), 'P0001');
    await countCall(tok, 'insurance');
    for (let i = 0; i < 10; i++) await countCall(tok, 'medical', true);
    await expectPgError(countCall(tok, 'medical', true), 'P0001');
    await expectPgError(countCall(tok, 'other'), 'P0001');
    const r = await t.pg.query<{ c: unknown }>(`select codef_calls c from app.unclaimed_request where token_hash = $1`, [tok]);
    expect(r.rows[0]!.c).toEqual({ medical: 6, insurance: 1, medical_2way: 10 });
  });

  it('제출: 발급자 기기 키·DEK(customer_link)·입력 파일(unclaimed_input) → submitted, 이후 모든 함수 거부', SLOW, async () => {
    expect((await keys(tok)).map((k) => k.device_key_id).sort()).toEqual([DA1, DA2].sort());
    await submit(tok);
    const r = await t.pg.query<{ s: string; p: string; owner: string; by: string }>(
      `select r.status::text s, f.purpose::text p, f.owner_user_id::text owner, k.created_by by from app.unclaimed_request r
         join app.file_object f on f.id = r.input_file_id join app.data_key k on k.id = f.data_key_id where r.token_hash = $1`,
      [tok],
    );
    expect(r.rows).toEqual([{ s: 'submitted', p: 'unclaimed_input', owner: PA, by: 'customer_link' }]);
    await expectPgError(open(tok), 'P0001');
    await expectPgError(countCall(tok, 'insurance'), 'P0001');
    await expectPgError(submit(tok), 'P0001');
    const audit = await t.pg.query<{ a: string }>(`select action a from audit.audit_log where entity_type = 'unclaimed_request' order by id`);
    expect(audit.rows.map((x) => x.a)).toEqual(['unclaimed_open', ...Array(5).fill('unclaimed_verify'), 'unclaimed_consent', 'unclaimed_submit']);
    // 설계사는 제출 파일 id 를 읽는다(토큰 해시는 못 읽는다)
    const seen = await planner(async (tx) => (await tx.execute<{ f: string }>(sql`select input_file_id::text f from app.unclaimed_request where customer_id = ${CA1}`)).rows);
    expect(seen.length).toBe(1);
    expect(seen[0]!.f).toBeTruthy();
    await expectPgError(planner((tx) => tx.execute(sql`select token_hash from app.unclaimed_request`)), '42501');
  });

  it('5번 틀리면 locked(맞는 날짜도), 이후 모든 함수가 예외', SLOW, async () => {
    const lockTok = H('a2');
    await issue(CA2, lockTok);
    await open(lockTok);
    for (let i = 0; i < 4; i++) await verify(lockTok, '2000-01-01');
    expect(await verify(lockTok, '2000-01-01')).toEqual({ ok: false, status: 'locked', remaining_attempts: 0 });
    expect(await statusOf(lockTok)).toBe('locked');
    await expectPgError(verify(lockTok, '1990-01-01'), 'P0001');
    await expectPgError(open(lockTok), 'P0001');
    await expectPgError(keys(lockTok), 'P0001');
    await expectPgError(countCall(lockTok, 'medical'), 'P0001');
    await expectPgError(submit(lockTok), 'P0001');
  });

  it('시간이 지난 링크: 열람은 expired 로 남기고, 다른 함수의 거부 뒤에는 settle 이 만료를 커밋한다', SLOW, async () => {
    const expTok = H('a3');
    await t.pg.query(`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, created_at, expires_at, created_by)
                      values ($1, $2, $3, now() - interval '4 days', now() - interval '1 day', $4)`, [TA, CA2, expTok, PA]);
    expect((await open(expTok)).status).toBe('expired');
    expect(await statusOf(expTok)).toBe('expired');
    const exp2 = H('a4');
    await t.pg.query(`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, created_at, expires_at, created_by)
                      values ($1, $2, $3, now() - interval '4 days', now() - interval '1 day', $4)`, [TA, CA2, exp2, PA]);
    await expectPgError(countCall(exp2, 'medical'), 'P0001');
    expect(await statusOf(exp2)).toBe('pending'); // 예외로 되돌려졌다
    expect(await settle(exp2)).toBe('expired');
    expect(await statusOf(exp2)).toBe('expired');
  });

  it('같은 고객에 열린 링크 둘은 23505, 설계사는 회수만(제출 표시는 못 한다)', SLOW, async () => {
    const id = await issue(CA2, H('a5'));
    await expectPgError(issue(CA2, H('a6')), '23505');
    await open(H('a5')); // opened→submitted 는 전이로는 허용되니 정책이 막는지 본다
    await expectPgError(planner((tx) => tx.execute(sql`update app.unclaimed_request set status = 'submitted' where id = ${id}`)), '42501');
    await planner((tx) => tx.execute(sql`update app.unclaimed_request set status = 'revoked' where id = ${id}`));
    expect(await statusOf(H('a5'))).toBe('revoked');
    await expectPgError(open(H('a5')), 'P0001');
  });

  it('RLS: 다른 테넌트 설계사는 링크를 못 보고, admin 은 보지만 발급하지 못한다', SLOW, async () => {
    const other = await inTenant(t.db, ctx(TB, OB, 'owner'), async (tx) => (await tx.execute(sql`select id from app.unclaimed_request`)).rows);
    expect(other).toEqual([]);
    const admin = await inTenant(t.db, ctx(TA, AA, 'admin'), async (tx) => (await tx.execute(sql`select id from app.unclaimed_request`)).rows);
    expect(admin.length).toBeGreaterThan(0);
    await expectPgError(
      inTenant(t.db, ctx(TA, AA, 'admin'), (tx) =>
        tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
          values (${TA}, ${CA1}, ${H('a7')}::bytea, now() + interval '3 days', ${AA})`),
      ),
      '42501',
    );
    // 배정 assistant 도 발급하지 못한다(제출물이 발급자 기기 키로 암호화되므로 담당 설계사 본인만)
    await expectPgError(
      inTenant(t.db, ctx(TA, SA, 'assistant'), (tx) =>
        tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
          values (${TA}, ${CA1}, ${H('a8')}::bytea, now() + interval '3 days', ${SA})`),
      ),
      '42501',
    );
  });

  it('로그인한 사용자 컨텍스트·모르는 토큰으로는 부를 수 없다', SLOW, async () => {
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.unclaimed_open(${H('a1')}::bytea)`)), 'P0001');
    await expectPgError(open(H('9f')), 'P0001');
  });
});

describe('미청구 결정 묶음(0049)', () => {
  const file = async (purpose: string) =>
    (
      await t.pg.query<{ id: string }>(
        `insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
         values ($1, $2, $3, $4, 'application/json', 10, 60, $5, gen_random_bytes(32)) returning id`,
        [TA, PA, purpose, `t/d/${crypto.randomUUID()}`, KA],
      )
    ).rows[0]!.id;

  it('insert 는 version 1, version 이 맞는 UPDATE 만 1 올리고 어긋나면 0행', SLOW, async () => {
    const f1 = await file('unclaimed_decisions');
    const f2 = await file('unclaimed_decisions');
    const v = await planner(async (tx) =>
      (await tx.execute<{ version: number }>(sql`insert into app.unclaimed_decision_set (tenant_id, customer_id, file_id, updated_by)
        values (${TA}, ${CA1}, ${f1}, ${PA}) returning version`)).rows[0]!.version,
    );
    expect(v).toBe(1);
    const up = await planner((tx) => tx.execute(sql`update app.unclaimed_decision_set set file_id = ${f2}, updated_by = ${PA} where customer_id = ${CA1} and version = 1`));
    expect(affected(up)).toBe(1);
    const stale = await planner((tx) => tx.execute(sql`update app.unclaimed_decision_set set file_id = ${f1}, updated_by = ${PA} where customer_id = ${CA1} and version = 1`));
    expect(affected(stale)).toBe(0);
    const row = await t.pg.query<{ version: number; file_id: string }>(`select version, file_id::text file_id from app.unclaimed_decision_set where customer_id = $1`, [CA1]);
    expect(row.rows).toEqual([{ version: 2, file_id: f2 }]);
  });

  it('결정 파일은 쓰는 사람 소유의 unclaimed_decisions 용도여야 하고, 다른 테넌트는 못 본다', SLOW, async () => {
    const wrong = await file('consent_evidence');
    await expectPgError(
      planner((tx) => tx.execute(sql`update app.unclaimed_decision_set set file_id = ${wrong}, updated_by = ${PA} where customer_id = ${CA1}`)),
      '42501',
    );
    // 배정 assistant 는 결정 묶음을 쓰지 못한다(새로 넣기 42501, 바꾸기 0행)
    const assistant = <T>(fn: Parameters<typeof inTenant<T>>[2]) => inTenant<T>(t.db, ctx(TA, SA, 'assistant'), fn);
    const ok = await file('unclaimed_decisions');
    await expectPgError(
      assistant((tx) => tx.execute(sql`insert into app.unclaimed_decision_set (tenant_id, customer_id, file_id, updated_by) values (${TA}, ${CA2}, ${ok}, ${SA})`)),
      '42501',
    );
    expect(affected(await assistant((tx) => tx.execute(sql`update app.unclaimed_decision_set set updated_by = ${SA} where customer_id = ${CA1}`)))).toBe(0);
    const other = await inTenant(t.db, ctx(TB, OB, 'owner'), async (tx) => (await tx.execute(sql`select customer_id from app.unclaimed_decision_set`)).rows);
    expect(other).toEqual([]);
  });
});
