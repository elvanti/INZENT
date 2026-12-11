import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, DA1, DA2, inTenant, OA, OB, P256, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { CA1, CA2, DOC, SEED_M3 } from './fixtures-m3';

// 0055: 고객 인증 링크 쿠폰. 운영자 지급 → 조직 대표·관리자가 나눠 줌 → 링크 발급은 몫 안에서 → 고객 제출 때 1장 사용.
let t: TestDb;
const u = (x: string) => `00000000-0000-4000-8000-0000000000${x}`;
const OP = u('9a');
const MORE_DOCS = { unique_id: u('e2'), sensitive: u('e3'), third_party: u('e4'), claim_delegation: u('e5') };
const ALL_DOCS = [DOC, ...Object.values(MORE_DOCS)];
const H = (b: string) => Buffer.from(b.repeat(32), 'hex');
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
const op = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_operator', fn);
const as = (role: string, user: string, tenant = TA) => <T>(fn: Parameters<typeof inTenant<T>>[2]) =>
  inTenant<T>(t.db, ctx(tenant, user, role as never), fn);

const grant = (tenant: string, user: string | null, qty: number, operator = OP) =>
  op(async (tx) => (await tx.execute<{ b: number }>(sql`select app.coupon_grant(${operator}::uuid, ${tenant}::uuid, ${user}::uuid, ${qty}, '테스트') b`)).rows[0]!.b);
const lookup = (email: string) => op(async (tx) => (await tx.execute(sql`select * from app.coupon_lookup(${email})`)).rows);
const distribute = (role: string, actor: string, to: string, qty: number) =>
  as(role, actor)(async (tx) => (await tx.execute<{ b: number }>(sql`select app.coupon_distribute(${to}::uuid, ${qty}) b`)).rows[0]!.b);
const balance = async (tenant: string, user: string | null) =>
  (await t.pg.query<{ b: number }>(`select balance b from app.coupon_wallet where tenant_id = $1 and user_id is not distinct from $2`, [tenant, user])).rows[0]?.b ?? 0;
const issue = (customer: string, tok: Buffer) =>
  as('planner', PA)((tx) =>
    tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
      values (${TA}, ${customer}, ${tok}::bytea, now() + interval '3 days', ${PA})`),
  );
const submitFlow = async (h: Buffer) => {
  await app((tx) => tx.execute(sql`select * from app.unclaimed_open(${h}::bytea)`));
  await app((tx) => tx.execute(sql`select * from app.unclaimed_verify(${h}::bytea, '1990-01-01'::date)`));
  await app((tx) => tx.execute(sql`select app.unclaimed_consent(${h}::bytea, ${`{${ALL_DOCS.join(',')}}`}::uuid[])`));
  await app((tx) =>
    tx.execute(sql`select app.unclaimed_submit(${h}::bytea, ${crypto.randomUUID()}::uuid, 1,
      ${JSON.stringify([DA1, DA2].map((d) => ({ device_key_id: d, alg: P256, enc: '01', wrapped_dek: '02' })))}::jsonb,
      ${JSON.stringify({ storage_key: `t/x/${crypto.randomUUID()}`, mime: 'application/json', size_bytes: 10, cipher_bytes: 60, sha256_cipher: 'bb'.repeat(32) })}::jsonb)`),
  );
};

beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3]) await t.pg.exec(s);
  await t.pg.query(`update app.customer set birth_date = '1990-01-01' where id in ($1, $2)`, [CA1, CA2]);
  for (const [type, id] of Object.entries(MORE_DOCS))
    await t.pg.query(
      `insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, body_text, effective_at)
       values ($1, $2, 'v1', sha256(convert_to($3, 'UTF8')), $4, $3, '2026-01-01')`,
      [id, type, `${type} 본문`, `seed:legal/${type}/v1`],
    );
  await t.pg.query(`insert into app.operator_account (id, email, name, status, password_hash, totp_secret_enc)
                    values ($1, 'op@example.com', '운영', 'active', 'h', '\\x01')`, [OP]);
  await t.pg.query(`insert into app.operator_account (id, email, name, status) values ($1, 'off@example.com', '꺼짐', 'disabled')`, [u('9b')]);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

describe('쿠폰 지급(운영자)', () => {
  it('공용분·사람에게 준다. 보조·남의 사람·0장·꺼진 운영자는 거절. 원장과 감사가 남는다', SLOW, async () => {
    expect(await grant(TA, null, 10)).toBe(10);
    expect(await grant(TA, null, 5)).toBe(15);
    expect(await grant(TB, OB, 3)).toBe(3);
    await expectPgError(grant(TA, SA, 1), 'P0001'); // 보조는 링크를 보내지 않는다
    await expectPgError(grant(TA, OB, 1), 'P0001'); // 다른 테넌트 사람
    await expectPgError(grant(TA, null, 0), 'P0001');
    await expectPgError(grant(TA, null, 1, u('9b')), 'P0001'); // 꺼진 운영자
    const led = await t.pg.query(`select kind, delta from app.coupon_ledger where tenant_id = $1 order by id`, [TA]);
    expect(led.rows).toEqual([{ kind: 'grant', delta: 10 }, { kind: 'grant', delta: 5 }]);
    const aud = await t.pg.query(`select count(*)::int n from audit.audit_log where action = 'coupon_grant'`);
    expect(aud.rows[0]).toEqual({ n: 3 });
  });

  it('운영자만 부른다(앱은 실행 권한이 없다)', SLOW, async () => {
    await expectPgError(app((tx) => tx.execute(sql`select app.coupon_grant(${OP}::uuid, ${TA}::uuid, null, 1, null)`)), '42501');
    await expectPgError(app((tx) => tx.execute(sql`select * from app.coupon_lookup('pa@x.com')`)), '42501');
  });

  it('이메일로 소속 테넌트·몫을 본다', SLOW, async () => {
    expect(await lookup('ob@x.com')).toEqual([
      expect.objectContaining({ tenant_id: TB, tenant_kind: 'solo', user_id: OB, role: 'owner', user_balance: 3, pool_balance: 0 }),
    ]);
    expect(await lookup('pa@x.com')).toEqual([
      expect.objectContaining({ tenant_id: TA, tenant_kind: 'org', role: 'planner', user_balance: 0, pool_balance: 15 }),
    ]);
    expect(await lookup('nobody@x.com')).toEqual([]);
  });
});

describe('나눠 주기(조직 대표·관리자)', () => {
  it('대표·관리자는 공용분에서 구성원에게 옮긴다. 설계사·보조·모자람·남의 사람은 거절', SLOW, async () => {
    expect(await distribute('owner', OA, PA, 4)).toBe(11);
    expect(await distribute('admin', AA, AA, 1)).toBe(10); // 자기에게도
    expect(await balance(TA, PA)).toBe(4);
    expect(await balance(TA, null)).toBe(10);
    await expectPgError(distribute('planner', PA, PA, 1), '42501');
    await expectPgError(distribute('owner', OA, SA, 1), 'IZC02');
    await expectPgError(distribute('owner', OA, OB, 1), 'IZC02');
    await expectPgError(distribute('owner', OA, PA, 11), 'IZC01');
    // 역할 설정을 속여도 DB 의 소속 역할을 본다
    await expectPgError(as('owner', PA)((tx) => tx.execute(sql`select app.coupon_distribute(${PA}::uuid, 1)`)), '42501');
    await expectPgError(as('owner', OB, TB)((tx) => tx.execute(sql`select app.coupon_distribute(${OB}::uuid, 1)`)), 'IZC01'); // 공용분 0
    expect(await balance(TA, null)).toBe(10);
  });

  it('앱은 몫을 직접 못 바꾸고, 설계사는 자기 몫만·대표는 조직 전부를 본다', SLOW, async () => {
    await expectPgError(as('owner', OA)((tx) => tx.execute(sql`update app.coupon_wallet set balance = 999`)), '42501');
    await expectPgError(
      as('owner', OA)((tx) => tx.execute(sql`insert into app.coupon_wallet (tenant_id, user_id, balance) values (${TA}, ${OA}, 9)`)),
      '42501',
    );
    const seen = (role: string, user: string) =>
      as(role, user)(async (tx) => (await tx.execute<{ user_id: string | null }>(sql`select user_id from app.coupon_wallet order by user_id nulls first`)).rows.map((r) => r.user_id));
    expect(await seen('planner', PA)).toEqual([PA]);
    expect((await seen('owner', OA)).sort()).toEqual([null, AA, PA].sort());
    expect(await as('owner', OB, TB)(async (tx) => (await tx.execute(sql`select 1 from app.coupon_wallet where tenant_id = ${TA}`)).rows)).toEqual([]);
  });
});

describe('링크 발급·사용', () => {
  it('몫(4) 안에서만 열린 링크를 둔다. 회수·만료된 링크는 자리를 비운다. 제출하면 1장 쓴다', SLOW, async () => {
    const extra = [u('71'), u('72'), u('73'), u('74')];
    await t.pg.query(
      `insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, created_via, birth_date)
       select x, $1, $2, $2, '손님', 'manual', '1990-01-01' from unnest($3::uuid[]) x`,
      [TA, PA, extra],
    );
    await issue(CA1, H('c1'));
    await issue(CA2, H('c2'));
    await issue(extra[0]!, H('c3'));
    await issue(extra[1]!, H('c4'));
    await expectPgError(issue(extra[2]!, H('c5')), 'IZC01'); // 4장 = 열린 링크 4개
    // 회수하면 자리가 난다
    await as('planner', PA)((tx) => tx.execute(sql`update app.unclaimed_request set status = 'revoked' where customer_id = ${extra[1]!}`));
    await issue(extra[2]!, H('c5'));
    await expectPgError(issue(extra[3]!, H('c6')), 'IZC01');
    // 고객 제출 → 1장 사용(몫 4 → 3, 열린 링크 4 → 3). 여전히 새 링크는 자리가 없다
    await submitFlow(H('c1'));
    expect(await balance(TA, PA)).toBe(3);
    const use = await t.pg.query(`select kind, delta, unclaimed_request_id is not null r from app.coupon_ledger where kind = 'use'`);
    expect(use.rows).toEqual([{ kind: 'use', delta: -1, r: true }]);
    await expectPgError(issue(extra[3]!, H('c6')), 'IZC01');
    // 나눠 받으면 보낼 수 있다
    await distribute('owner', OA, PA, 1);
    await issue(extra[3]!, H('c6'));
  });

  it('쿠폰 이전에 보낸 링크(coupon = false)는 몫을 세지도 쓰지도 않는다. 앱은 그 칸을 못 쓴다', SLOW, async () => {
    await t.pg.query(`update app.unclaimed_request set coupon = false where token_hash = $1`, [H('c2')]);
    const before = await balance(TA, PA);
    await submitFlow(H('c2'));
    expect(await balance(TA, PA)).toBe(before);
    await expectPgError(
      as('planner', PA)((tx) =>
        tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by, coupon)
          values (${TA}, ${CA2}, ${H('c7')}::bytea, now() + interval '3 days', ${PA}, false)`),
      ),
      '42501',
    );
  });

  it('원장은 고치거나 지울 수 없다', SLOW, async () => {
    await expect(t.pg.query(`update app.coupon_ledger set delta = 100`)).rejects.toThrow(/append-only/);
    await expect(t.pg.query(`delete from app.coupon_ledger`)).rejects.toThrow(/append-only/);
  });
});
