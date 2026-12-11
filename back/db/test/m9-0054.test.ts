import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, KA, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, encBlob, SEED_M3 } from './fixtures-m3';
import { invariantViolations } from './invariants';

// 0054: 진료 메모·고객 계좌번호 평문 칸(2026-12-10 사용자 결정). 옛 암호문은 평문을 쓰는 같은 UPDATE 로 비운다
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const run = <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => inTenant(t.db, planner, async (tx) => (await tx.execute<T>(q)).rows);
const accountOf = (customerId: string) =>
  t.pg.query<{ id: string; number: string | null; holder: string | null; encrypted: boolean }>(
    `select id, account_number as number, holder_name as holder, account_encrypted as encrypted
       from app.customer_bank_account where customer_id = $1 and deleted_at is null order by created_at`,
    [customerId],
  );

describe('0054 진료 메모·계좌번호 평문', () => {
  it('DB 불변 조건(RLS FORCE·소유자·PUBLIC 실행 없음)을 지킨다', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('진료 메모: 앱이 평문을 쓰고 읽으며, 같은 UPDATE 로 옛 암호문을 비운다', SLOW, async () => {
    expect((await run<{ s: boolean }>(sql`select medical_note_stored as s from app.customer where id = ${CA1}`))[0]).toEqual({ s: true });
    const r = await run<{ note: string; s: boolean }>(sql`update app.customer set medical_note = '가짜 메모', medical_note_enc = null
                                                         where id = ${CA1} returning medical_note as note, medical_note_stored as s`);
    expect(r).toEqual([{ note: '가짜 메모', s: false }]);
    await expectPgError(run(sql`update app.customer set medical_note = '' where id = ${CA2}`), '23514');
    await expectPgError(run(sql`update app.customer set medical_note = ${'가'.repeat(4001)} where id = ${CA2}`), '23514');
  });

  it('계좌: 평문으로 넣고, 옛 암호문 행은 평문을 쓰며 암호문을 비운다(DEK 소유 검사에 걸리지 않는다)', SLOW, async () => {
    const legacy = (await accountOf(CA1)).rows[0]!;
    expect(legacy).toMatchObject({ number: null, holder: null, encrypted: true });
    await run(sql`update app.customer_bank_account set account_number = '110-123-456789', holder_name = '홍길동', account_enc = null
                   where id = ${legacy.id}`);
    expect((await accountOf(CA1)).rows[0]).toMatchObject({ number: '110-123-456789', holder: '홍길동', encrypted: false });
    await run(sql`insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_number, holder_name)
                   values (${TA}, ${CA2}, '신한', '220-11-2222', '김철수')`);
    expect((await accountOf(CA2)).rows).toEqual([expect.objectContaining({ number: '220-11-2222', encrypted: false })]);
  });

  it('계좌: 평문·암호문 둘 다 없거나 둘 다 있거나 번호 형식이 틀리면 거부', SLOW, async () => {
    const ins = (number: string | null, enc: Uint8Array | null) =>
      run(sql`insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_number, holder_name, account_enc)
               values (${TA}, ${CA2}, '신한', ${number}, ${number ? '김' : null}, ${enc}::bytea)`);
    await expectPgError(ins(null, null), '23514');
    await expectPgError(ins('220-11-2222', encBlob(KA)), '23514');
    await expectPgError(ins('abc', null), '23514');
    await expectPgError(ins('--', null), '23514');
  });

  it('계좌 저장 플래그가 꺼지면 평문 계좌도 넣거나 고치지 못한다', SLOW, async () => {
    await t.pg.query(`update app.tenant_feature_flag set enabled = false where tenant_id = $1 and key = 'customer_account_storage'`, [TA]);
    try {
      await expectPgError(
        run(sql`insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_number, holder_name)
                 values (${TA}, ${CA2}, '신한', '1234', '김')`),
        '23514',
      );
      const id = (await accountOf(CA2)).rows[0]!.id;
      await expectPgError(run(sql`update app.customer_bank_account set account_number = '5678' where id = ${id}`), '23514');
    } finally {
      await t.pg.query(`update app.tenant_feature_flag set enabled = true where tenant_id = $1 and key = 'customer_account_storage'`, [TA]);
    }
  });
});
