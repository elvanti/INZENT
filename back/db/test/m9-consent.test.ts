import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, CAO, DOC, FA, SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { CLA, SEED_M5 } from './fixtures-m5';

// 0013·0040: 동의 근거(서명·증빙 파일)는 그 고객 담당자의 것이어야 하고, 서명은 이 고객(서명 당사자)·이 동의 문서의 것이어야 한다
let t: TestDb;
let sigA: string;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
  // 청구 CLA 의 피보험자(CA1)가 DOC 를 담아 한 서명(fixture 의 claimant 서명은 당사자 행·문서가 없어 근거가 못 된다)
  sigA = (
    await t.pg.query<{ id: string }>(
      `insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, consent_document_ids, signed_at)
       values ($1, $2, 'insured', '김고객', 'in_person', $3, $4, $5, now()) returning id`,
      [TA, CLA, FA, Buffer.alloc(32, 7), [DOC]],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const record = (customer: string, method: string, signature: string | null, file: string | null) =>
  inTenant(t.db, planner, (tx) =>
    tx.execute(sql`insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, signature_id, evidence_file_id, collected_by_user_id, granted_at)
                   values (${TA}, ${customer}, ${DOC}, true, ${method}, ${signature}, ${file}, ${PA}, now())`),
  );

describe('동의 근거 검사(0013)', () => {
  it('담당 고객 + 담당자 청구의 살아 있는 서명 / 담당자의 consent_evidence 파일은 기록된다', SLOW, async () => {
    await record(CA1, 'in_person_signature', sigA, null);
    await record(CA1, 'paper_upload', null, FA);
  });

  it('다른 담당자 고객에 내 서명·파일을 근거로 걸 수 없다(앱·슈퍼유저 모두 — BEFORE 트리거가 RLS보다 먼저 막음)', SLOW, async () => {
    await expectPgError(record(CAO, 'in_person_signature', sigA, null), 'P0001');
    await expectPgError(t.pg.query(`insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, signature_id, collected_by_user_id, granted_at)
                                    values ($1, $2, $3, true, 'in_person_signature', $4, $5, now())`, [TA, CAO, DOC, sigA, PA]), 'P0001');
  });

  it('같은 담당자의 다른 고객 서명, 이 문서를 담지 않은 서명은 근거가 될 수 없다(0040)', SLOW, async () => {
    // CA2(김가족)의 동의를 CA1(김고객)이 한 서명으로 기록하려는 경우
    await expectPgError(record(CA2, 'in_person_signature', sigA, null), 'P0001');
    const fixtureSig = (
      await t.pg.query<{ id: string }>(`select id from app.signature where tenant_id = $1 and party_role = 'claimant' limit 1`, [TA])
    ).rows[0]!.id;
    await expectPgError(record(CA1, 'in_person_signature', fixtureSig, null), 'P0001');
  });

  it('무효 표시된 서명, 용도가 다른 파일은 근거가 될 수 없다', SLOW, async () => {
    const other = (await t.pg.query<{ id: string }>(`select id from app.file_object where tenant_id = $1 and purpose <> 'consent_evidence' limit 1`, [TA])).rows[0]!.id;
    await expectPgError(record(CA1, 'paper_upload', null, other), 'P0001');
    await t.pg.exec(`alter table app.signature disable trigger signature_immutable; update app.signature set invalidated_at = now() where id = '${sigA}';
                     alter table app.signature enable trigger signature_immutable`);
    await expectPgError(record(CA1, 'in_person_signature', sigA, null), 'P0001');
  });
});
