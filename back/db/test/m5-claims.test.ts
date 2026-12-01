import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claim, claimAttachment, claimParty, claimStatusHistory, claimTarget, signature, signatureRequest } from './support/schema/app';
import { claimFormLayout, claimTemplate } from './support/schema/ref';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, KA, KB, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CAO, encBlob, FA, SEED_M3 } from './fixtures-m3';
import { INS_LIFE, INS_NL, SEED_M4 } from './fixtures-m4';
import { CLA, CLB, LAYOUT_NL, SEED_M5, TPL_DRAFT, TPL_LIFE, TPL_NL } from './fixtures-m5';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const admin = ctx(TA, AA, 'admin');
const owner = ctx(TA, OA, 'owner');
type C = typeof planner;
const h32 = (b: number) => new Uint8Array(32).fill(b);
// 0019 file_once: 같은 DEK·같은 암호문 해시의 살아 있는 파일은 1개라, 파일 행마다 다른 해시를 쓴다
const uniqueSha = () => crypto.getRandomValues(new Uint8Array(32));

const newClaim = (c: C, v: { owner?: string; template?: string; line?: string; insured?: string | null; createdBy?: string } = {}) =>
  inTenant(t.db, c, async (tx) => {
    const r = await tx.execute<{ id: string; claim_no: number }>(sql`
      insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_customer_id, insured_name)
      values (${TA}, ${v.owner ?? PA}, ${v.createdBy ?? c.userId}, ${v.line ?? 'non_life'}::app.insurance_line, ${v.template ?? TPL_NL},
              'in_person', ${v.insured === undefined ? CA1 : v.insured}, '김고객') returning id, claim_no`);
    return r.rows[0]!;
  });
const setStatus = (c: C, id: string, status: string, role: 'bz_app' | 'bz_crypto' | 'bz_jobs' = 'bz_app') =>
  inTenant(t.db, c, (tx) => tx.execute(sql`update app.claim set status = ${status}::app.claim_status where id = ${id}`), role);
const statusOf = async (id: string) =>
  (await t.pg.query<{ s: string }>(`select status::text s from app.claim where id = $1`, [id])).rows[0]!.s;
const sign = (c: C, claim: string, role = 'insured') =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
                   values (${TA}, ${claim}, ${role}::app.party_role, '김고객', 'in_person', ${FA}, ${h32(1)}::bytea, now())`),
  );
/** draft에서 대상 1개를 붙인다(문서 등록·document_ready 전제). */
const addTarget1 = (id: string) =>
  inTenant(t.db, planner, (tx) =>
    tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values (${TA}, ${id}, 1, ${INS_NL})`),
  );
/** 민감 경로(bz_crypto, 소유 planner)로 대상마다 묶음 문서를 등록한다(M6). */
const registerDocs = (id: string) =>
  inTenant(
    t.db,
    planner,
    async (tx) => {
      const targets = (await tx.execute<{ id: string }>(sql`select id from app.claim_target where claim_id = ${id}`)).rows;
      for (const tg of targets) {
        const f = (
          await tx.execute<{ id: string }>(sql`insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
            values (${TA}, ${PA}, 'claim_document', ${'doc/' + crypto.randomUUID()}, 'application/pdf', 1, 50, ${KA}, ${uniqueSha()}::bytea) returning id`)
        ).rows[0]!.id;
        await tx.execute(sql`insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, generated_by_user_id)
                             values (${TA}, ${tg.id}, 'fax_bundle', ${f}, 1, ${h32(8)}::bytea, ${PA})`);
      }
    },
    'bz_crypto',
  );
/** draft → signed → (문서 등록) document_ready(crypto) */
const toDocumentReady = async (id: string) => {
  await addTarget1(id);
  await setStatus(planner, id, 'signed');
  await registerDocs(id);
  await setStatus(planner, id, 'document_ready', 'bz_crypto');
};
/** … → sending */
const toSending = async (id: string) => {
  await toDocumentReady(id);
  await setStatus(planner, id, 'sending');
};

describe('전이 표', () => {
  it('ref.claim_status_transition = packages/shared claims/status.ts CLAIM_TRANSITIONS(같은 내용 유지)', SLOW, async () => {
    const r = await t.pg.query<{ f: string; t: string; c: boolean }>(
      `select from_status::text f, to_status::text t, crypto_only c from ref.claim_status_transition order by 1, 2`,
    );
    const expected = [
      ['draft', 'signed'], ['draft', 'awaiting_signature'], ['awaiting_signature', 'signed'], ['awaiting_signature', 'draft'],
      ['signed', 'draft'], ['signed', 'document_ready', true], ['document_ready', 'draft'], ['document_ready', 'sending'],
      ['sending', 'sent'], ['sending', 'partially_failed'], ['sending', 'failed'], ['sending', 'canceled'],
      ['partially_failed', 'sending'], ['failed', 'sending'], ['draft', 'canceled'], ['awaiting_signature', 'canceled'],
      ['signed', 'canceled'],
    ].map(([f, to, c]) => ({ f: f as string, t: to as string, c: c === true }));
    const key = (x: { f: string; t: string }) => `${x.f}>${x.t}`;
    expect(r.rows.map((x) => ({ ...x })).sort((a, b) => key(a).localeCompare(key(b)))).toEqual(
      expected.sort((a, b) => key(a).localeCompare(key(b))),
    );
  });
});

describe('청구 생성', () => {
  it('번호는 테넌트별로 차례로 붙고, 상태는 draft로 시작한다', SLOW, async () => {
    const a = await newClaim(planner);
    const b = await newClaim(planner);
    expect(b.claim_no).toBe(a.claim_no + 1);
    expect(await statusOf(a.id)).toBe('draft');
    await expectPgError(
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name, status)
                       values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, 'in_person', 'x', 'signed')`),
      ),
      '42501',
    );
  });

  it('템플릿은 게시본이고 업권이 맞아야 한다', SLOW, async () => {
    await expectPgError(newClaim(planner, { template: TPL_DRAFT }), 'P0001');
    await expectPgError(newClaim(planner, { template: TPL_LIFE }), 'P0001');
  });

  it('assistant 대리 작성은 되고, admin·남의 고객·남의 소유는 안 된다', SLOW, async () => {
    await newClaim(assistant, { createdBy: SA });
    await expectPgError(newClaim(admin), '42501');
    await expectPgError(newClaim(owner, { owner: OA, insured: CA1 }), '42501'); // 피보험 고객이 다른 설계사 것
    await expectPgError(newClaim(planner, { insured: CAO }), '42501');
  });

  it('다른 테넌트 청구를 재청구 원본으로 걸 수 없다(FK)', SLOW, async () => {
    await expectPgError(
      t.pg.query(
        `insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name, source, reclaim_of_id)
         values ($1, $2, $2, 'non_life', $3, 'in_person', 'x', 'reclaim', $4)`,
        [TA, PA, TPL_NL, CLB],
      ),
      '23503',
    );
  });

  it('암호문 DEK는 청구 소유 planner 것', SLOW, async () => {
    const ins = (dek: string) =>
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name, values_enc)
                       values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, 'in_person', 'x', ${encBlob(dek)}::bytea)`),
      );
    await ins(KA);
    await expectPgError(ins(KB), 'P0001');
  });
});

describe('상태 전이·내용 잠금', () => {
  it('표에 없는 전이는 거부, document_ready는 bz_crypto만', SLOW, async () => {
    const { id } = await newClaim(planner);
    await expectPgError(setStatus(planner, id, 'sent'), 'P0001');
    await addTarget1(id);
    await setStatus(planner, id, 'signed');
    await registerDocs(id);
    await expectPgError(setStatus(planner, id, 'document_ready'), 'P0001');
    await setStatus(planner, id, 'document_ready', 'bz_crypto');
    expect(await statusOf(id)).toBe('document_ready');
  });

  it('상태 이력: 전이마다 한 줄, 실행 역할 기록, 앱은 고칠 수 없다', SLOW, async () => {
    const { id } = await newClaim(planner);
    await toDocumentReady(id);
    const r = await inTenant(t.db, planner, async (tx) =>
      (await tx.execute<{ f: string; t: string; r: string; u: string }>(sql`
        select from_status::text f, to_status::text t, db_role r, actor_user_id::text u from app.claim_status_history
         where claim_id = ${id} order by id`)).rows,
    );
    expect(r).toEqual([
      { f: 'draft', t: 'signed', r: 'bz_app', u: PA },
      { f: 'signed', t: 'document_ready', r: 'bz_crypto', u: PA },
    ]);
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim_status_history set reason = 'x'`)), '42501');
    await expectPgError(
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.claim_status_history (tenant_id, claim_id, to_status, db_role) values (${TA}, ${id}, 'sent', 'x')`),
      ),
      '42501',
    );
    await expectPgError(t.pg.query(`update app.claim_status_history set reason = 'x' where claim_id = $1`, [id]), 'P0001');
  });

  it('내용은 draft에서만: signed에서 values 수정 거부, memo는 허용, draft로 되돌리며 수정은 허용', SLOW, async () => {
    const { id } = await newClaim(planner);
    await setStatus(planner, id, 'signed');
    const upd = (q: ReturnType<typeof sql>) => inTenant(t.db, planner, (tx) => tx.execute(q));
    await expectPgError(upd(sql`update app.claim set values = '{"a":1}' where id = ${id}`), 'P0001');
    await upd(sql`update app.claim set memo = '메모' where id = ${id}`);
    await upd(sql`update app.claim set status = 'draft', values = '{"a":1}' where id = ${id}`);
    expect(await statusOf(id)).toBe('draft');
  });

  it('전송 중에는 삭제할 수 없고, sending 진입 시 submitted_at이 찍힌다', SLOW, async () => {
    const { id } = await newClaim(planner);
    await toSending(id);
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim set deleted_at = now() where id = ${id}`)), 'P0001');
    const r = await t.pg.query<{ s: string | null }>(`select submitted_at::text s from app.claim where id = $1`, [id]);
    expect(r.rows[0]!.s).not.toBeNull();
    await setStatus(planner, id, 'sent', 'bz_jobs');
    await expectPgError(setStatus(planner, id, 'draft'), 'P0001'); // sent는 종단
  });

  it('bz_crypto는 소유 planner 본인 청구만 다룬다(owner 컨텍스트로는 0행)', SLOW, async () => {
    const { id } = await newClaim(planner);
    await setStatus(planner, id, 'signed');
    const r = await inTenant(
      t.db,
      owner,
      async (tx) => (await tx.execute(sql`update app.claim set status = 'document_ready' where id = ${id} returning id`)).rows,
      'bz_crypto',
    );
    expect(r).toEqual([]);
    expect(await statusOf(id)).toBe('signed');
  });
});

describe('서명', () => {
  it('draft로 되돌리면 서명은 무효화(행은 남음)되고 다시 서명할 수 있다', SLOW, async () => {
    const { id } = await newClaim(planner);
    await sign(planner, id);
    await setStatus(planner, id, 'signed');
    await expectPgError(sign(planner, id, 'claimant'), 'P0001'); // signed 상태에서는 서명 추가 불가
    await setStatus(planner, id, 'draft');
    const r = await t.pg.query<{ n: number; live: number }>(
      `select count(*)::int n, count(*) filter (where invalidated_at is null)::int live from app.signature where claim_id = $1`,
      [id],
    );
    expect(r.rows[0]).toEqual({ n: 1, live: 0 });
    await sign(planner, id);
  });

  it('서명은 불변(앱은 UPDATE 권한 없음, 슈퍼유저도 트리거가 막음), 비대면 서명은 앱이 직접 못 넣는다', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.signature set signer_name = 'x'`)), '42501');
    await expectPgError(t.pg.query(`update app.signature set signer_name = 'x' where claim_id = $1`, [CLA]), 'P0001');
    await expectPgError(t.pg.query(`delete from app.signature where claim_id = $1`, [CLA]), 'P0001');
    const { id } = await newClaim(planner);
    await expectPgError(
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
                       values (${TA}, ${id}, 'insured', 'x', 'untact', ${FA}, ${h32(2)}::bytea, now())`),
      ),
      '42501',
    );
  });
});

describe('대상·첨부·당사자', () => {
  const addTarget = (c: C, claim: string, seq: number, insurer: number, layout: string | null = null) =>
    inTenant(t.db, c, (tx) =>
      tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id, form_layout_id) values (${TA}, ${claim}, ${seq}, ${insurer}, ${layout})`),
    );

  it('대상은 1..3사, 보험사 중복 불가, 양식은 그 청구 템플릿·보험사에 맞아야 한다', SLOW, async () => {
    const { id } = await newClaim(planner);
    await addTarget(planner, id, 1, INS_NL, LAYOUT_NL);
    await expectPgError(addTarget(planner, id, 2, INS_NL), '23505');
    await expectPgError(addTarget(planner, id, 4, INS_LIFE), '23514');
    await expectPgError(addTarget(planner, id, 2, INS_LIFE, LAYOUT_NL), 'P0001');
  });

  it('대상 상태는 전이 표대로, 대상 추가는 draft에서만', SLOW, async () => {
    const { id } = await newClaim(planner);
    await addTarget(planner, id, 1, INS_NL);
    // 0020: 대상 상태는 bz_app·bz_jobs가 직접 못 바꾼다(문서 경로 bz_crypto·전송 기록 트리거만)
    const st = (s: string, role: 'bz_app' | 'bz_jobs' | 'bz_crypto' = 'bz_crypto') =>
      inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim_target set status = ${s}::app.target_status where claim_id = ${id}`), role);
    await expectPgError(st('sending'), 'P0001');
    await st('document_ready');
    await st('queued');
    await expectPgError(st('sending', 'bz_app'), '42501');
    await expectPgError(st('sending', 'bz_jobs'), '42501');
    await setStatus(planner, id, 'signed');
    await expectPgError(addTarget(planner, id, 2, INS_LIFE), 'P0001');
  });

  it('첨부 합계 50장, 남의 파일 불가, draft에서만', SLOW, async () => {
    const { id } = await newClaim(planner);
    // 0019 attach_file_once: 같은 청구에 같은 파일은 첨부 1개라, 첨부마다 새 파일(PA·KA 소유)을 만든다
    const newFile = async () =>
      (
        await inTenant(t.db, planner, (tx) =>
          tx.execute<{ id: string }>(sql`insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
            values (${TA}, ${PA}, 'claim_attachment', ${'att/' + crypto.randomUUID()}, 'image/jpeg', 1, 50, ${KA}, ${uniqueSha()}::bytea) returning id`),
        )
      ).rows[0]!.id;
    const add = async (order: number, pages: number, file?: string) => {
      const f = file ?? (await newFile());
      return inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.claim_attachment (tenant_id, claim_id, file_id, page_order, page_count, uploaded_by)
                       values (${TA}, ${id}, ${f}, ${order}, ${pages}, 'planner')`),
      );
    };
    await add(1, 30);
    await add(2, 20);
    await expectPgError(add(3, 1), '23514');
    // 하나를 지우면(soft) 자리가 난다
    await inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim_attachment set deleted_at = now() where claim_id = ${id} and page_order = 2`));
    await add(3, 1);
    await setStatus(planner, id, 'signed');
    await expectPgError(add(4, 1), 'P0001');
  });

  it('당사자: 남의 고객 연결 불가, draft 밖 수정 불가, 암호문 DEK = 청구 소유자', SLOW, async () => {
    const { id } = await newClaim(planner);
    const party = (customer: string | null, enc?: Uint8Array) =>
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.claim_party (tenant_id, claim_id, role, customer_id, name, rrn_enc)
                       values (${TA}, ${id}, 'insured', ${customer}, '김고객', ${enc ?? null}::bytea)`),
      );
    await expectPgError(party(CAO), '42501');
    await expectPgError(party(CA1, encBlob(KB)), 'P0001');
    await party(CA1, encBlob(KA));
    await setStatus(planner, id, 'signed');
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim_party set name = 'x' where claim_id = ${id}`)),
      'P0001',
    );
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select rrn_enc from app.claim_party`)), '42501');
  });
});

describe('서명 링크 (D-031)', () => {
  const link = (claim: string, b: number) =>
    inTenant(t.db, planner, (tx) =>
      tx.execute(sql`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by)
                     values (${TA}, ${claim}, ${h32(b)}::bytea, '{insured}', now() + interval '72 hours', ${PA})`),
    );

  it('청구당 열린 링크 1개, 설계사는 회수만 하고 열람·제출 상태는 못 만든다, token_hash는 못 읽는다', SLOW, async () => {
    const { id } = await newClaim(planner);
    await link(id, 3);
    await expectPgError(link(id, 4), '23505');
    const set = (s: string) =>
      inTenant(t.db, planner, (tx) => tx.execute(sql`update app.signature_request set status = ${s}::app.sigreq_status where claim_id = ${id}`));
    await expectPgError(set('opened'), '42501');
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select token_hash from app.signature_request`)), '42501');
    await set('revoked');
    await expectPgError(set('pending'), 'P0001'); // 종착 상태에서 되살리기 불가 (WITH CHECK 전에 트리거)
    await link(id, 5);
  });

  it('제출(submitted)은 2차 확인 통과(verified_at) 없이 불가', SLOW, async () => {
    await expectPgError(
      t.pg.query(`update app.signature_request set status = 'opened' where claim_id = $1;`, [CLA]).then(() =>
        t.pg.query(`update app.signature_request set status = 'submitted' where claim_id = $1`, [CLA]),
      ),
      '23514',
    );
  });

  it('비대면 대기 청구를 draft로 되돌리면 열린 링크가 회수된다', SLOW, async () => {
    const { id } = await newClaim(planner);
    await link(id, 6);
    await setStatus(planner, id, 'awaiting_signature');
    await setStatus(planner, id, 'draft');
    const r = await t.pg.query<{ s: string }>(`select status::text s from app.signature_request where claim_id = $1`, [id]);
    expect(r.rows).toEqual([{ s: 'revoked' }]);
  });
});

describe('템플릿 불변', () => {
  it('게시된 템플릿은 내용을 못 바꾸고 retired로만 간다, 게시본 삭제 불가', SLOW, async () => {
    await expectPgError(t.pg.query(`update ref.claim_template set schema = '{"x":1}' where id = $1`, [TPL_NL]), 'P0001');
    await expectPgError(t.pg.query(`delete from ref.claim_template where id = $1`, [TPL_NL]), 'P0001');
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`update ref.claim_template set status = 'retired'`)), '42501');
    await t.pg.query(`update ref.claim_template set status = 'retired' where id = $1`, [TPL_LIFE]);
    await expectPgError(t.pg.query(`update ref.claim_template set status = 'published' where id = $1`, [TPL_LIFE]), 'P0001');
  });
});

describe('Drizzle 정의', () => {
  it('M5 테이블 select()가 bz_app 권한으로 돈다(암호문·토큰 열이 정의에 없음)', SLOW, async () => {
    const n = await inTenant(t.db, planner, async (tx) => {
      const out: Record<string, number> = {};
      for (const [k, tb] of Object.entries({ claim, claimParty, claimTarget, claimAttachment, signatureRequest, signature, claimStatusHistory, claimTemplate, claimFormLayout }))
        out[k] = (await tx.select().from(tb)).length;
      return out;
    });
    expect(Object.values(n).every((x) => x > 0)).toBe(true);
    const [c] = await inTenant(t.db, planner, (tx) => tx.select().from(claim).where(sql`${claim.id} = ${CLA}`));
    expect(c).toMatchObject({ id: CLA, line: 'non_life', templateId: TPL_NL, insuredName: '김고객' });
  });
});
