import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, DA1, DA2, P256, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { CLA, SEED_M5, TPL_NL } from './fixtures-m5';

// 0015: 고객 공개 서명 경로(토큰만). bz_app 연결, 사용자·테넌트 컨텍스트 없음.
let t: TestDb;
const H = (b: string) => Buffer.from(b.repeat(32), 'hex');
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
  await t.pg.query(`update app.customer set birth_date = '1990-01-01' where id = $1`, [CA1]);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const open = (h: Buffer) => app(async (tx) => (await tx.execute<{ status: string; insured_name_masked: string; insurers: string[]; remaining_attempts: number }>(sql`select * from app.sigreq_open(${h}::bytea)`)).rows[0]!);
const verify = (h: Buffer, d: string) => app(async (tx) => (await tx.execute<{ ok: boolean; status: string; remaining_attempts: number }>(sql`select * from app.sigreq_verify(${h}::bytea, ${d}::date)`)).rows[0]!);
const keys = (h: Buffer) => app(async (tx) => (await tx.execute<{ device_key_id: string; generation: number }>(sql`select * from app.sigreq_recipient_keys(${h}::bytea)`)).rows);
const submit = (h: Buffer, dek: string, roles = ['insured']) =>
  app(async (tx) =>
    (
      await tx.execute<{ claim_status: string; signed_roles: string[] }>(sql`select * from app.sigreq_submit(${h}::bytea, ${dek}::uuid, 1,
        ${JSON.stringify([DA1, DA2].map((d) => ({ device_key_id: d, alg: P256, enc: '01', wrapped_dek: '02' })))}::jsonb,
        ${JSON.stringify(roles.map((role) => ({ role, signer_name: '김고객', preview_sha256: 'aa'.repeat(32), storage_key: `t/x/${crypto.randomUUID()}`, mime: 'image/png', size_bytes: 10, cipher_bytes: 60, sha256_cipher: 'bb'.repeat(32) })))}::jsonb)`)
    ).rows[0]!,
  );

describe('고객 공개 서명 경로(0015)', () => {
  const tok = H('aa'); // fixtures-m5: CLA의 링크(insured, pending)

  it('열람: pending→opened, 가린 이름·보험사·남은 시도만', SLOW, async () => {
    expect(await open(tok)).toMatchObject({ status: 'opened', insured_name_masked: '김**', insurers: ['가나손보'], remaining_attempts: 5 });
  });

  it('확인 전에는 수신자 키·제출 불가, 틀린 생년월일은 시도 차감, 맞으면 통과(생년월일은 응답에 없음)', SLOW, async () => {
    await expectPgError(keys(tok), 'P0001');
    expect(await verify(tok, '1991-01-01')).toEqual({ ok: false, status: 'opened', remaining_attempts: 4 });
    expect(await verify(tok, '1990-01-01')).toEqual({ ok: true, status: 'opened', remaining_attempts: 4 });
    const k = await keys(tok);
    expect(k.map((x) => x.device_key_id).sort()).toEqual([DA1, DA2].sort());
  });

  it('제출: 청구 담당자 DEK(customer_link)·서명 이미지 파일·비대면 서명 → 링크 submitted, 청구 signed, 같은 토큰 재사용 불가', SLOW, async () => {
    const dek = crypto.randomUUID();
    expect(await submit(tok, dek)).toEqual({ claim_status: 'signed', signed_roles: ['insured'] });
    const s = await t.pg.query<{ m: string; r: string; owner: string; by: string }>(
      `select s.method m, sr.status::text r, f.owner_user_id::text owner, k.created_by by from app.signature s
         join app.signature_request sr on sr.id = s.signature_request_id join app.file_object f on f.id = s.image_file_id
         join app.data_key k on k.id = f.data_key_id where s.claim_id = $1 and s.method = 'untact'`, [CLA]);
    expect(s.rows).toEqual([{ m: 'untact', r: 'submitted', owner: PA, by: 'customer_link' }]);
    await expectPgError(submit(tok, crypto.randomUUID()), 'P0001');
    const audit = await t.pg.query<{ a: string }>(`select action a from audit.audit_log where entity_type = 'signature_request' order by id`);
    expect(audit.rows.map((r) => r.a)).toEqual(['sigreq_open', 'sigreq_submit']);
  });

  it('5번 틀리면 영구 잠김(맞는 날짜도 거부), 시간이 지난 링크는 expired', SLOW, async () => {
    const claim = (await t.pg.query<{ id: string }>(`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_customer_id, insured_name)
                                                     values ($1, $2, $2, 'non_life', $3, 'untact', $4, '김고객') returning id`, [TA, PA, TPL_NL, CA1])).rows[0]!.id;
    const lockTok = H('cc');
    await t.pg.query(`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by) values ($1, $2, $3, '{insured}', now() + interval '1 day', $4)`, [TA, claim, lockTok, PA]);
    await open(lockTok);
    for (let i = 0; i < 5; i++) await verify(lockTok, '2000-01-01');
    expect(await verify(lockTok, '1990-01-01')).toEqual({ ok: false, status: 'locked', remaining_attempts: 0 });
    await t.pg.query(`update app.signature_request set status = 'revoked' where claim_id = $1 and status in ('pending','opened')`, [claim]);
    const expTok = H('dd');
    await t.pg.query(`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, created_at, expires_at, created_by)
                      values ($1, $2, $3, '{insured}', now() - interval '4 days', now() - interval '1 day', $4)`, [TA, claim, expTok, PA]);
    expect((await open(expTok)).status).toBe('expired');
    // 0040: 만료 직전에 시작한 트랜잭션이 기다리는 사이 만료되면, 트랜잭션 시작 시각(now())이 아니라 실제 시각으로 판정한다
    await t.pg.query(`update app.signature_request set status = 'revoked' where claim_id = $1 and status in ('pending','opened')`, [claim]);
    const lateTok = H('ee');
    await t.pg.query(`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by)
                      values ($1, $2, $3, '{insured}', clock_timestamp() + interval '1 second', $4)`, [TA, claim, lateTok, PA]);
    const late = await app(async (tx) => {
      await tx.execute(sql`select pg_sleep(1.5)`);
      return (await tx.execute<{ status: string }>(sql`select * from app.sigreq_open(${lateTok}::bytea)`)).rows[0]!.status;
    });
    expect(late).toBe('expired');
  });

  it('로그인한 사용자 컨텍스트·모르는 토큰으로는 부를 수 없다', SLOW, async () => {
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`select * from app.sigreq_open(${H('aa')}::bytea)`)), 'P0001');
    await expectPgError(open(createHash('sha256').update('nope').digest()), 'P0001');
  });
});
