import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentRecord, customer, customerBankAccount, customerRelation, excelImportJob, fileObject } from './support/schema/app';
import { code, codeGroup, codeMap, consentDocument } from './support/schema/ref';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, KA, KB, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, CAO, CB1, DOC, encBlob, FA, SEED_M3 } from './fixtures-m3';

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
const assistant = ctx(TA, SA, 'assistant');
const admin = ctx(TA, AA, 'admin');
const owner = ctx(TA, OA, 'owner');
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
const visibleCustomers = (c: typeof planner) =>
  inTenant(t.db, c, async (tx) => ids((await tx.execute<{ id: string }>(sql`select id from app.customer`)).rows));
const newCustomer = (c: typeof planner, ownerId: string, extra: { createdBy?: string; medical?: Uint8Array; rrn?: Uint8Array } = {}) =>
  inTenant(t.db, c, async (tx) => {
    const r = await tx.execute<{ id: string }>(sql`
      insert into app.customer (tenant_id, owner_user_id, created_by_user_id, name, created_via, medical_note_enc, rrn_enc)
      values (${TA}, ${ownerId}, ${extra.createdBy ?? c.userId}, '새고객', 'manual',
              ${extra.medical ?? null}::bytea, ${extra.rrn ?? null}::bytea) returning id`);
    return r.rows[0]!.id;
  });
const setFlag = (key: string, on: boolean) =>
  t.pg.query(
    `insert into app.tenant_feature_flag (tenant_id, key, enabled) values ($1, $2, $3)
       on conflict (tenant_id, key) do update set enabled = excluded.enabled`,
    [TA, key, on],
  );

describe('고객 가시성 (owner_scope)', () => {
  it('planner는 자기 고객만, owner·admin은 테넌트 전체, 배정된 assistant는 그 planner 고객만', SLOW, async () => {
    expect(await visibleCustomers(planner)).toEqual([CA1, CA2].sort());
    expect(await visibleCustomers(admin)).toEqual([CA1, CA2, CAO].sort());
    expect(await visibleCustomers(owner)).toEqual([CA1, CA2, CAO].sort());
    expect(await visibleCustomers(assistant)).toEqual([CA1, CA2].sort());
  });

  it('배정이 해제된 assistant는 아무것도 못 본다', SLOW, async () => {
    await t.pg.query(`update app.assistant_assignment set revoked_at = now() where assistant_user_id = $1`, [SA]);
    try {
      expect(await visibleCustomers(assistant)).toEqual([]);
    } finally {
      await t.pg.query(`update app.assistant_assignment set revoked_at = null where assistant_user_id = $1`, [SA]);
    }
  });

  it('bz_app은 암호문 열(rrn_enc·medical_note_enc)을 읽을 수 없다', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select medical_note_enc from app.customer`)), '42501');
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select rrn_enc from app.customer`)), '42501');
  });
});

describe('고객 쓰기', () => {
  it('planner는 자기 소유로, assistant는 배정 planner 소유로 대리 입력할 수 있다', SLOW, async () => {
    await newCustomer(planner, PA);
    const id = await newCustomer(assistant, PA, { createdBy: SA });
    const r = await t.pg.query<{ o: string; c: string }>(`select owner_user_id o, created_by_user_id c from app.customer where id = $1`, [id]);
    expect(r.rows[0]).toEqual({ o: PA, c: SA });
  });

  it.each([
    ['admin이 planner 소유로 생성', admin, PA, undefined],
    ['assistant가 배정 밖(owner) 소유로 생성', assistant, OA, SA],
    ['planner가 남의 소유로 생성', planner, OA, undefined],
    ['created_by를 남으로 위조', planner, PA, SA],
  ])('%s → 거부', SLOW, async (_n, c, ownerId, createdBy) => {
    await expectPgError(newCustomer(c, ownerId, { createdBy }), '42501');
  });

  it('수정은 소유 planner·배정 assistant만(admin UPDATE는 0행), 수정마다 version +1', SLOW, async () => {
    const upd = (c: typeof planner) =>
      inTenant(t.db, c, async (tx) =>
        (await tx.execute<{ version: number }>(sql`update app.customer set memo = 'm' where id = ${CA2} returning version`)).rows,
      );
    expect(await upd(admin)).toEqual([]);
    const v1 = (await upd(planner))[0]!.version;
    const v2 = (await upd(assistant))[0]!.version;
    expect(v2).toBe(v1 + 1);
  });

  it('소유자·테넌트·생성자·생성 경로는 바꿀 수 없다(열 GRANT 없음)', SLOW, async () => {
    for (const set of [sql`owner_user_id = ${OA}`, sql`tenant_id = ${TA}`, sql`created_by_user_id = ${PA}`, sql`created_via = 'excel'`])
      await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.customer set ${set} where id = ${CA1}`)), '42501');
  });

  it('hard DELETE 권한 없음(soft delete는 deleted_at)', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`delete from app.customer where id = ${CA2}`)), '42501');
  });

  it('전화번호는 숫자만(정규화 강제)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`update app.customer set phone = '010-1234-5678' where id = ${CA1}`)),
      '23514',
    );
  });
});

describe('N1 가드와 암호문 DEK 소유자', () => {
  it('customer_rrn_storage 켜짐(기본, 0035) → rrn_enc 저장 허용, 조직이 끄면 거부', SLOW, async () => {
    await newCustomer(planner, PA, { rrn: encBlob(KA) });
    await setFlag('customer_rrn_storage', false);
    try {
      await expectPgError(newCustomer(planner, PA, { rrn: encBlob(KA) }), '23514');
    } finally {
      await setFlag('customer_rrn_storage', true);
    }
  });

  it('암호문 DEK가 그 고객 소유 planner의 active DEK가 아니면 거부', SLOW, async () => {
    await newCustomer(planner, PA, { medical: encBlob(KA) });
    await newCustomer(assistant, PA, { createdBy: SA, medical: encBlob(KA) }); // 대리 입력도 planner DEK
    await expectPgError(newCustomer(planner, PA, { medical: encBlob(KB) }), 'P0001'); // 다른 테넌트 DEK
    await expectPgError(newCustomer(owner, OA, { medical: encBlob(KA) }), 'P0001'); // 같은 테넌트 남의 DEK
  });

  it('shredded DEK로는 새 암호문을 못 쓴다', SLOW, async () => {
    const k = crypto.randomUUID();
    await t.pg.exec(`begin;
      insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by, status) values ('${k}', '${TA}', '${PA}', 1, 'planner_device', 'active');
      insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
        select '${k}', id, alg, '\\x01', '\\x01' from app.device_key where user_id = '${PA}' and status = 'active';
      commit;
      update app.data_key set status = 'shredded', shredded_at = now() where id = '${k}';`);
    await expectPgError(newCustomer(planner, PA, { medical: encBlob(k) }), 'P0001');
  });

  it('파일의 DEK도 파일 소유자 것이어야 한다', SLOW, async () => {
    const ins = (dek: string) =>
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
                       values (${TA}, ${PA}, 'claim_attachment', ${'k/' + crypto.randomUUID()}, 'image/jpeg', 1, 50, ${dek}, ${new Uint8Array(32)}::bytea)`),
      );
    await ins(KA);
    await expectPgError(ins(KB), 'P0001');
  });
});

describe('자식 행(관계·계좌·동의)', () => {
  it('관계는 두 고객 모두 쓸 수 있어야 만든다(남의 고객과 연결 불가)', SLOW, async () => {
    const link = (c: typeof planner, a: string, b: string) =>
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`insert into app.customer_relation (tenant_id, customer_id, related_customer_id, relation_code) values (${TA}, ${a}, ${b}, 'parent')`),
      );
    await expectPgError(link(planner, CA1, CAO), '42501');
    await link(planner, CA2, CA1);
  });

  it('다른 테넌트 고객과의 관계는 FK가 막는다(슈퍼유저도)', SLOW, async () => {
    await expectPgError(
      t.pg.query(`insert into app.customer_relation (tenant_id, customer_id, related_customer_id, relation_code) values ($1, $2, $3, 'x')`, [TA, CA1, CB1]),
      '23503',
    );
  });

  it('관계·동의는 부모 고객이 보이는 사람에게만 보인다', SLOW, async () => {
    await t.pg.query(
      `insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, collected_by_user_id, granted_at)
       values ($1, $2, $3, true, 'paper_upload', $4, now())`,
      [TA, CAO, DOC, OA],
    );
    const seen = (c: typeof planner) =>
      inTenant(t.db, c, async (tx) => ({
        consents: (await tx.execute<{ c: string }>(sql`select distinct customer_id c from app.consent_record order by 1`)).rows.map((r) => r.c),
      }));
    expect((await seen(planner)).consents).toEqual([CA1]);
    expect((await seen(admin)).consents).toEqual([CA1, CAO].sort());
  });

  it('계좌: 플래그 꺼지면 거부, bz_app은 account_enc를 못 읽는다', SLOW, async () => {
    const ins = () =>
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_enc) values (${TA}, ${CA1}, '004', ${encBlob(KA)}::bytea)`),
      );
    await ins();
    await setFlag('customer_account_storage', false);
    try {
      await expectPgError(ins(), '23514');
    } finally {
      await setFlag('customer_account_storage', true);
    }
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select account_enc from app.customer_bank_account`)), '42501');
  });

  it('계좌 암호문 DEK = 고객 소유 planner DEK', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, owner, (tx) =>
        tx.execute(sql`insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_enc) values (${TA}, ${CAO}, '004', ${encBlob(KA)}::bytea)`),
      ),
      'P0001',
    );
  });

  it('동의: 수집자는 본인으로만 기록, 기록 후에는 철회(revoked_at)만 바꿀 수 있다', SLOW, async () => {
    const ins = (c: typeof planner, collector: string) =>
      inTenant(t.db, c, async (tx) =>
        (
          await tx.execute<{ id: string }>(sql`insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, evidence_file_id, collected_by_user_id, granted_at)
                       values (${TA}, ${CA1}, ${DOC}, true, 'in_person_signature', ${FA}, ${collector}, now()) returning id`)
        ).rows[0]!.id,
      );
    const id = await ins(assistant, SA);
    await expectPgError(ins(assistant, PA), '42501');
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.consent_record set granted = false where id = ${id}`)), '42501');
    const r = await inTenant(t.db, planner, (tx) =>
      tx.execute<{ id: string }>(sql`update app.consent_record set revoked_at = now() where id = ${id} returning id`),
    );
    expect(r.rows).toHaveLength(1);
  });
});

describe('민감 경로(bz_crypto)와 엑셀 작업', () => {
  it('bz_crypto는 소유 planner 본인 고객의 암호문만 읽는다(owner·admin도 남의 것은 0행)', SLOW, async () => {
    const enc = (c: typeof planner) =>
      inTenant(
        t.db,
        c,
        async (tx) =>
          (await tx.execute<{ id: string }>(sql`select id from app.customer where medical_note_enc is not null and id = ${CA1}`)).rows,
        'bz_crypto',
      );
    expect(await enc(planner)).toHaveLength(1);
    expect(await enc(owner)).toEqual([]);
    expect(await enc(assistant)).toEqual([]);
  });

  it('엑셀 작업: 본인과 owner·admin만 보고, 상태는 본인만 바꾼다', SLOW, async () => {
    const jobs = (c: typeof planner) =>
      inTenant(t.db, c, async (tx) => (await tx.execute<{ user_id: string }>(sql`select user_id from app.excel_import_job`)).rows);
    expect(await jobs(planner)).toEqual([{ user_id: PA }]);
    expect(await jobs(admin)).toEqual([{ user_id: PA }]);
    expect(await jobs(assistant)).toEqual([]);
    const upd = (c: typeof planner) =>
      inTenant(t.db, c, async (tx) => (await tx.execute(sql`update app.excel_import_job set status = 'validating' returning id`)).rows);
    expect(await upd(admin)).toEqual([]);
    expect(await upd(planner)).toHaveLength(1);
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`update app.excel_import_job set report = '{"a":1}'::jsonb`)),
      '23514',
    );
  });
});

describe('Drizzle 정의', () => {
  it('M3 테이블 select()가 bz_app 권한으로 돈다(암호문 열이 정의에 없음)', SLOW, async () => {
    const n = await inTenant(t.db, planner, async (tx) => {
      const out: Record<string, number> = {};
      for (const [k, tb] of Object.entries({ customer, customerRelation, customerBankAccount, consentRecord, fileObject, excelImportJob, consentDocument, codeGroup, code, codeMap }))
        out[k] = (await tx.select().from(tb)).length;
      return out;
    });
    expect(n.customer).toBeGreaterThanOrEqual(2);
    expect(n.consentDocument).toBe(1);
    const [c] = await inTenant(t.db, planner, (tx) => tx.select().from(customer).where(sql`${customer.id} = ${CA1}`));
    expect(c).toMatchObject({ id: CA1, ownerUserId: PA, name: '김고객', phone: '01012345678', createdVia: 'manual' });
  });
});
