import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, DOC, SEED_M3 } from './fixtures-m3';

// 0060: 미청구 CODEF 중계의 요청 상태. 같은 요청 번호는 한 번만 센다(멱등), 표에는 상태만.
let t: TestDb;
const H = (b: string) => Buffer.from(b.repeat(32), 'hex');
const u = (s: string) => `00000000-0000-4000-8000-0000000000${s}`;
const D = { unique_id: u('e2'), sensitive: u('e3'), third_party: u('e4'), claim_delegation: u('e5') };
const R1 = '10000000-0000-4000-8000-000000000001';
const R2 = '10000000-0000-4000-8000-000000000002';
const R3 = '10000000-0000-4000-8000-000000000003';
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
const planner = <T>(fn: Parameters<typeof inTenant<T>>[2]) => inTenant<T>(t.db, ctx(TA, PA, 'planner'), fn);

beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3]) await t.pg.exec(s);
  await t.pg.query(`update app.customer set birth_date = '1990-01-01' where id in ($1, $2)`, [CA1, CA2]);
  await t.pg.query(`insert into app.coupon_wallet (tenant_id, user_id, balance) values ($1, $2, 100)`, [TA, PA]);
  for (const [type, id] of Object.entries(D))
    await t.pg.query(
      `insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, body_text, effective_at)
       values ($1, $2, 'v1', sha256(convert_to($3, 'UTF8')), $4, $3, '2026-01-01')`,
      [id, type, `${type} 본문`, `seed:legal/${type}/v1`],
    );
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const ready = async (customer: string, tok: Buffer) => {
  await planner((tx) =>
    tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
      values (${TA}, ${customer}, ${tok}::bytea, now() + interval '3 days', ${PA})`),
  );
  await app((tx) => tx.execute(sql`select * from app.unclaimed_open(${tok}::bytea)`));
  await app((tx) => tx.execute(sql`select * from app.unclaimed_verify(${tok}::bytea, '1990-01-01'::date)`));
  const ids = [DOC, D.unique_id, D.sensitive, D.third_party, D.claim_delegation];
  await app((tx) => tx.execute(sql`select app.unclaimed_consent(${tok}::bytea, ${`{${ids.join(',')}}`}::uuid[])`));
};
const start = (tok: Buffer, id: string, api = 'medical', twoWay = false) =>
  app(
    async (tx) =>
      (
        await tx.execute<{ status: string; started: boolean }>(
          sql`select * from app.unclaimed_relay_start(${tok}::bytea, ${id}::uuid, ${api}, ${twoWay})`,
        )
      ).rows[0]!,
  );
const finish = (tok: Buffer, id: string, ok: boolean) =>
  app((tx) => tx.execute(sql`select app.unclaimed_relay_finish(${tok}::bytea, ${id}::uuid, ${ok})`));
const status = (tok: Buffer, id: string) =>
  app(
    async (tx) =>
      (await tx.execute<{ s: string | null }>(sql`select app.unclaimed_relay_status(${tok}::bytea, ${id}::uuid) s`)).rows[0]!
        .s,
  );
const calls = async (tok: Buffer) =>
  (await t.pg.query<{ c: Record<string, number> }>(`select codef_calls c from app.unclaimed_request where token_hash = $1`, [tok]))
    .rows[0]!.c;

describe('미청구 중계 요청 상태(0060)', () => {
  it('같은 번호는 한 번만 센다: 두 번째 접수는 started = false, 호출 횟수 그대로', SLOW, async () => {
    const tok = H('d1');
    await ready(CA1, tok);
    expect(await start(tok, R1)).toEqual({ status: 'running', started: true });
    expect(await start(tok, R1)).toEqual({ status: 'running', started: false });
    expect((await calls(tok)).medical).toBe(1);
    expect(await status(tok, R1)).toBe('running');
    await finish(tok, R1, true);
    expect(await status(tok, R1)).toBe('done');
    expect(await start(tok, R1)).toEqual({ status: 'done', started: false });
    // 끝난 뒤 다시 적어도 바뀌지 않는다
    await finish(tok, R1, false);
    expect(await status(tok, R1)).toBe('done');
    // 새 번호는 새로 센다
    expect((await start(tok, R2)).started).toBe(true);
    expect((await calls(tok)).medical).toBe(2);
  });

  it('번호의 링크·조회 종류가 다르면 거부, 다른 링크 토큰으로는 상태를 못 본다', SLOW, async () => {
    const tok = H('d1');
    await expectPgError(start(tok, R1, 'insurance'), 'P0001');
    await expectPgError(start(tok, R1, 'medical', true), 'P0001');
    const other = H('d2');
    await ready(CA2, other);
    await expectPgError(start(other, R1), 'P0001');
    expect(await status(other, R1)).toBeNull();
    await finish(other, R2, false); // 남의 번호는 끝도 못 적는다
    expect(await status(tok, R2)).toBe('running');
  });

  it('330초가 지나도 running 이면 실패로 보인다', SLOW, async () => {
    const tok = H('d1');
    expect((await start(tok, R3, 'insurance')).started).toBe(true);
    await t.pg.query(`update app.unclaimed_relay set created_at = now() - interval '331 seconds' where id = $1`, [R3]);
    expect(await status(tok, R3)).toBe('failed');
    expect(await start(tok, R3, 'insurance')).toEqual({ status: 'failed', started: false });
  });

  it('회수·만료된 링크로는 결과 상태를 못 본다(0073)', SLOW, async () => {
    const tok = H('d1'); // 고객마다 열린 링크는 하나라 앞 시험의 링크를 쓴다(이 시험이 그 링크를 마지막으로 쓴다)
    const R4 = '10000000-0000-4000-8000-000000000004';
    expect((await start(tok, R4)).started).toBe(true);
    await finish(tok, R4, true);
    expect(await status(tok, R4)).toBe('done');
    await t.pg.query(`update app.unclaimed_request set created_at = now() - interval '2 days', expires_at = now() - interval '1 second' where token_hash = $1`, [tok]);
    expect(await status(tok, R4)).toBeNull();
    await t.pg.query(
      `update app.unclaimed_request set expires_at = now() + interval '1 day', status = 'revoked' where token_hash = $1`,
      [tok],
    );
    expect(await status(tok, R4)).toBeNull();
  });

  it('보험다모아 자동차보험 조회(car·carInfo·carFee)도 센다, 서버 전용 세션·모르는 이름은 거부(0074)', SLOW, async () => {
    const tok = H('d2'); // 두 번째 시험에서 연 CA2 링크
    const id = (n: string) => `10000000-0000-4000-8000-0000000000${n}`;
    expect((await start(tok, id('a1'), 'car')).started).toBe(true);
    expect((await start(tok, id('a2'), 'car', true)).started).toBe(true);
    expect((await start(tok, id('a3'), 'carInfo')).started).toBe(true);
    expect((await start(tok, id('a4'), 'carFee')).started).toBe(true);
    expect(await calls(tok)).toMatchObject({ car: 1, car_2way: 1, carInfo: 1, carFee: 1 });
    await expectPgError(start(tok, id('a5'), 'damoaSession'), 'P0001');
    await expectPgError(start(tok, id('a6'), 'cars'), 'P0001');
  });

  it('앱은 표를 직접 읽거나 쓰지 못한다(상태 함수만)', SLOW, async () => {
    await expectPgError(app((tx) => tx.execute(sql`select * from app.unclaimed_relay`)), '42501');
  });
});
